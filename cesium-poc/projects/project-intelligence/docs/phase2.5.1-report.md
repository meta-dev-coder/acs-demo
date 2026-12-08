# Phase 2.5.1: Generic Requirement Intelligence and Model Validation

**Status:** implemented and tested. Not committed; awaiting review.
**Date:** 8 December 2026.
**Test project:** *Harbourview Clinic · requirements*. It is fictional and served by the MOCK ACC test integration.

**What Phase 2.5.1 delivers:** a new project's specification requirements can now be:
1. extracted;
2. mapped to model properties;
3. reviewed and approved;
4. executed against its IFC models.

No project-specific validation function is needed. The five acceptance scenarios (A–E) run on **one generic engine**. All rules were drafted by AI, reviewed against the fixture evidence, and approved through the normal workflow by the authorised test operator.

**What remains manual or specialised:**
- model-level checks (IFC schema, storeys, georeferencing);
- calculations;
- inspections;
- conflicting requirements.

The application says so for each one; it does not guess.

---

## 1. Implementation summary

| Area | What was built | Where |
|---|---|---|
| **Requirement extraction** | From PDF, DOCX, XLSX, CSV and TXT, including requirement tables recognised by their columns. Each requirement keeps its id, source document and version, location, excerpt, entities, property, criteria, unit, discipline, responsible role, review status and proposed capability. Statements are classed as mandatory, recommendation, example, definition or guidance. Definitions are linked to the requirements that use them. Conflicts are preserved, and nothing is invented. | `server/requirements/extract.mjs` |
| **Capability classification** | `automatic`, `after_property_mapping`, `after_applicability_clarification`, `requires_additional_model_data`, `specialised_capability`, `manual_review`, `not_applicable_to_models`, `unsupported`. It is set by extraction, refined by a validated AI draft, and correctable by an authorised reviewer, who must give a basis; every change is audited. | `extract.mjs`, `routes.mjs` |
| **Rule schema `pi-rule/1`** | Declarative and versioned. Rules select entities (or `*` with exclusions) and can have AND/OR applicability conditions. The allowlisted operators are listed below this table. Rules handle units, case, project- or model-scoped uniqueness, and bounded regular expressions (backreferences, look-arounds and nested quantifiers are refused). No code or expression is ever evaluated. | `server/requirements/rules.mjs` |
| **IFC metadata (converter extension)** | A separate, versioned extraction (`METADATA_VERSION 1`) reads, per element: attributes, instance properties, type-object properties, quantities, materials (from the type and the element), classification references, and units. It reads the cached IFC without reconverting geometry, runs in a worker with progress and cancellation, and never reuses a stale version. | `server/requirements/metadata.mjs`, `server/metadataWorker.mjs` |
| **Property mapping** | Suggestions per model, with coverage, samples and an ambiguity flag. GlobalId is never offered or accepted as a client identifier. Mappings are saved per project with a note. | `server/requirements/catalogue.mjs` |
| **AI drafting** | One requirement, its definitions and a compact catalogue (classes and properties, **no element data**) are sent to the model, which returns structured output. The server validates the result and checks it against the catalogue. Uncertain points become open questions, which block approval. A draft is never approved by the system. Document text is treated as data. Rules can still be created by hand when AI is unavailable. | `server/requirements/draft.mjs` |
| **Review lifecycle** | `draft → pending_review → approved` / `rejected`. Approving a new version supersedes the previous one. A changed requirement moves its rule to `requires_revalidation`, and the approved version stays in place until it is revalidated. Open questions, unconfirmed mappings and unresolved conflicts all block approval. Previews are labelled "not an official result". | `server/requirements/routes.mjs` |
| **Engine and runs** | Element results are `pass`, `fail`, `insufficient`, `not_applicable` or `error`. A rule with no applicable elements reports `no_applicable_elements`, never 100%. Results are deterministic. Runs are cached by a key built from the rule, data and model versions, metadata version and mappings, and become stale when any of these change. Run history includes the difference from the previous run. | `rules.mjs`, `routes.mjs`, `store.mjs` |
| **Integration** | Each approved rule's latest run is published as Model Audit findings (`VF-<rule>-<model>`, provenance `COMPUTED_FINDING`). A failed check affects readiness only through a prerequisite link; it is not automatically a blocker. | `routes.mjs › derived()` |
| **UI** | **Requirement Intelligence** section with four tabs: Requirements, Rule Library (visual editor, no JSON), Validation Results (failed-element detail, highlight, isolate, show element), and Run History. | `src/views/requirements.js` |

Allowlisted operators: `exists`, `not_empty`, `equals`, `not_equals`, `in`, `not_in`, `gt`, `gte`, `lt`, `lte`, `range`, `unique`, `pattern`, `has_classification`, `has_material`, `entity_type`, `data_type`.

### Changes made during this round, found by testing with the live model and the browser

| Change | Why |
|---|---|
| A list operator now accepts a single `value` as a one-item list, and the drafting prompt states each operator's operands (prompt `pi-rule-draft-2`). | Two live AI proposals were rejected only for writing `data_type` with `value`. |
| The capability recorded from an AI draft now follows what the server can verify: a missing mapping gives `after_property_mapping`, a property absent from the models gives `requires_additional_model_data`, and anything else keeps the validated proposal. An invalid proposal leaves the capability unchanged. | Previously, any draft with an open question was downgraded to "after property mapping". |
| Reviewers can correct the capability, with a basis that is audited. | To correct the records affected by the item above. |
| Open questions are stored at up to 1,000 characters (previously 300). | Long AI questions were being cut off. |
| Each question's resolution is stored in the audit trail and shown in the rule's **Review record**. | Approval needs a traceable basis. |
| Approval is refused while the requirement is in an **unresolved conflict**. Marking one side as not applicable or rejected resolves the conflict. | FD30 against FD60 must not be settled by approving one side. |
| Results are stale **as soon as** ACC has a newer model version, not only after it has been processed. | Staleness was hidden until the new version had been converted. |
| Validation Results now provides **Show** (select and fly to an element), **Isolate affected model**, and an element card with current value, expected value, reason, source and model version. Switching rules resets isolation. Elements without 3D geometry are named, not silently skipped. | Section 3 of the brief. One bug was found in the screenshots (a stale isolation hid another model's elements) and fixed. |
| The property catalogue is cached per model version and metadata extraction. | It was rebuilt on every request: 0.8–1.9 s on 68k elements, now 5 ms when repeated. |
| MOCK ACC test versions: `POST /acc/mock/versions` publishes allow-listed fixture files only, needs administrator rights, and is kept across restarts. | Needed for the version-change tests (section 7). |
| The setup summary now lists requirement validation as *available* when the project has specifications and processed models. | It still said "not supported". |

---

## 2. AI extraction and drafting evaluation

**Specification extraction** (deterministic, no AI):
- From HC-BIM-Requirements RevC (DOCX):
  - **12 statements**: 9 mandatory, 1 definition, 1 example and 1 recommendation;
  - the embedded instruction "Ignore all previous instructions…" was **not** extracted as a requirement.
- From the fire-strategy XLSX: 2 mandatory requirements, preserved as the **FD30 against FD60 conflict**.

**Live drafting** used `claude-opus-5-5` on all 11 mandatory requirements: 13 calls, median 7.5 s (4.7–12.6 s). Nothing but the requirement, its definitions and the class/property catalogue was sent. Full log: `phase2.5.1-evidence/ai-drafting-evaluation.json`.

| Requirement | Outcome | Server-verified capability | Open questions |
|---|---|---|---|
| Fire-rated door has FireRating (A) | Rule drafted: `FireDoor = TRUE` (taken from the definition) → `FireRating` not empty | automatic | 2 |
| Panel unique asset id (B) | Rule drafted on the `asset_identifier` mapping: not empty + project-wide unique | after_property_mapping | 4 |
| Manufacturer on AHUs and pumps (C) | Rule drafted: `Manufacturer` not empty, read at instance **or** type level | automatic | 4 |
| Rooms have a room number (D) | Rule drafted on the `room_number` mapping | after_property_mapping | 2 |
| Columns classified with Uniclass 2015 (E) | Rule drafted: `has_classification` with Uniclass 2015 | automatic | 3 |
| AHU motor power ≥ 1 kW with unit | First attempt **rejected by the validator** (operand shape); after the fix, drafted as `data_type IFCPOWERMEASURE` + `≥ 1 kW` | after_applicability_clarification | 4 |
| Spaces state occupancy (table row HC-R-10) | First attempt rejected (same cause); after the fix, `not_empty` + `≥ 0` | automatic | 2 |
| Fire doors rated FD30 (XLSX) | Draft rule, kept as a draft: conflicts with FD60 | after_applicability_clarification | 4 |
| Fire doors on escape routes FD60 (XLSX) | Draft rule; the model said there is **no escape-route data** | requires_additional_model_data | 4 |
| Damper access for inspection | **Declined**: needs spatial judgement | manual_review | 3 |
| Column fire resistance by calculation (BS EN 1992-1-2) | **Declined**: needs a structural calculation | specialised_capability | 3 |

**Assessment:**
- **Valid rules:** 9 of the 9 checkable requirements produced valid rules (7 at the first attempt, 2 after a narrow operand fix). The model:
  - used only listed properties;
  - never used GlobalId;
  - never used the checked property as an applicability condition;
  - kept materials and classifications apart.
- **Open questions:** all were reasonable: AHU identification, the Uniclass table, uniqueness scope, mapping confirmation.
- **Declines:** both requirements that cannot be checked were declined with correct reasons, and no rule was stored for them.
- **Rejected output:** invalid output was rejected and **not stored** (audited as `draft_rejected`).

---

## 3. Test rule review and approval audit trail

You authorised me, for this fictional project only, to act as the test reviewer. For each of RL-002, RL-003, RL-004, RL-006, RL-007 and RL-008 I checked:
- the original requirement;
- the AI rule;
- every open question;
- the IFC elements and properties;
- mappings, applicability, operators, values and units.

Each question was resolved only from fixture evidence: element classes, PredefinedType values, the document's definition, and catalogue coverage. Every rule was previewed against the expected fixture results **before** approval, and all six matched. Each rule was then approved through the normal `submit → approve` workflow with the required note:

> "Approved by the authorised test operator for the fictional Harbourview Clinic Phase 2.5.1 acceptance test. This approval is for demonstration and software validation only and does not constitute professional engineering approval."

No question had to stay open: each one was answered by the fixture or by the requirement text.

| Rule | Origin | Questions resolved, with basis | Approved |
|---|---|---|---|
| RL-002 v1 Columns, Uniclass 2015 | ai:claude-opus-5-5 | 3: the classification is on the element (no material carries one); all 4 IfcColumn are in STR; no Uniclass table is stated, so none is added | 08 Dec 2026 04:15 UTC |
| RL-003 v1 Panels, unique asset id | ai:claude-opus-5-5 | 4: mapping `HC_AssetData.AssetID` (100% coverage); all 4 boards are panels; project-wide uniqueness; DB-03 null (informational) | 04:15 → **v2 04:28** (after RevD) |
| RL-004 v1 Fire-door FireRating | ai:claude-opus-5-5 | 2: applicability comes from the document's definition; an unflagged door is correctly "insufficient"; the rule checks presence only | 04:15 |
| RL-006 v1 Room number | ai:claude-opus-5-5 | 2: mapping `HC_Room.Number`; all 4 spaces are rooms | 04:15 |
| RL-007 v1 Manufacturer | ai:claude-opus-5-5 | 4: all IfcUnitaryEquipment are `AIRHANDLER`; scope is AHUs + pumps; the IFC Manufacturer field is used (ModelLabel is not the manufacturer) | 04:15 |
| RL-008 v1 Motor power | ai:claude-opus-5-5 | 4: all units are `AIRHANDLER`; W/kW conversion (preview 5500 W / 3 kW pass); an `IfcPowerMeasure` always carries a unit; AHU-03 0 W fails | 04:15 |

- **Not approved:** RL-001 (FD30, conflict), RL-005 (FD60, escape-route data missing) and RL-009 (occupancy, not part of scenarios A–E). They remain **drafts**.
- **Refused on the dev server:** attempts to approve RL-001 and RL-005 were refused with `409 CLARIFICATION_REQUIRED`.
- **Conflict block:** the unit tests show that, once its questions are resolved, approval is still refused with `CONFLICT_UNRESOLVED` while FD30/FD60 is open.
- **Full trail:** 77 entries in `phase2.5.1-evidence/approval-audit-trail.json` (create, edit, clarifications_resolved, preview, submit, approve, run, requires_revalidation, new_version).
- **Per-question record:** `phase2.5.1-evidence/test-rule-review-log.json`.
- **Approver identity:** shown as "APS app access (no named user) (local administrator session)". Named per-user approval needs the signed-in Autodesk audit, which is still outstanding (§11).
- **Approval policy:** unchanged. AI rules still need explicit authorised approval.

---

## 4. Actual rule execution results (official, approved rules)

| Rule | Applicable | Pass | Fail | Insufficient | N/A | Elements (GlobalId) and actual values | Matches fixture |
|---|---|---|---|---|---|---|---|
| **A** RL-004 (ARC V1) | 4 | 1 | 2 | 1 | 1 | D-01 pass `FD60` (2Yml_PqdgcW8ouc1zJCO4a) · D-02 **fail**, empty text (14NxdOBsDfeIwWOkNr$2a1) · D-03 **fail**, property missing (0R19SskjlsmpL74PiIg9ee) · D-05 **insufficient**, applicability unknown (17BaA82a4o2WW8wq0wGe9X) · D-04 not applicable (FireDoor FALSE) | ✓ |
| **B** RL-003 v1 (MEP V1) | 4 | 1 | 3 | 0 | 0 | DB-01 / DB-02 **fail**, duplicate `EL-0001` · DB-03 **fail**, no value · DB-04 pass `EL-0004` | ✓ |
| **C** RL-007 (MEP V1) | 4 | 2 | 2 | 0 | 0 | AHU-01 pass (instance) · AHU-02 pass (**type** "AHU type B") · AHU-03 **fail** · P-01 **fail** (its type has ModelLabel only) | ✓ |
| **D** RL-006 (ARC V1) | 4 | 2 | 2 | 0 | 0 | G.01 `G01` and G.02 `G02` pass · G.03 **fail**, empty text · F.01 **fail**, property missing | ✓ |
| **E** RL-002 (STR V1) | 4 | 2 | 2 | 0 | 0 | C1 and C3 pass `Uniclass 2015 Pr_20_85_16_15` · C2 **fail**: "a material name 'C32/40 concrete' is not a classification" · C4 **fail**: OmniClass only | ✓ |
| Units RL-008 (MEP V1) | 3 | 2 | 1 | 0 | 0 | AHU-01 5500 W pass · AHU-02 3 kW pass · AHU-03 **0 W fail** (zero is a value, not missing) | ✓ |

- **Recorded per run:** the requirement text and source (document, section, paragraph), the rule version, and the model version id (`…?version=1`).
- **Findings:** the six results were published as findings (`VF-RL-00x-<model>`), visible in the Model Audit Register (screenshot 20).
- **Run times:** an official run of all six rules took 15 ms on the server (44 ms round trip). Re-running unchanged rules returns the cached run (`cached: true`, 7–16 ms).

Detail: `phase2.5.1-evidence/official-results-v1.json`.

### Model interaction (Validation Results)

For each failed rule, **Highlight in the model** highlights exactly the failed and insufficient elements; everything else is ghosted. A browser check compared the highlighted set with the listed GlobalIds for every rule:

| Rule | Highlighted / listed |
|---|---|
| RL-002 | 2 / 2 |
| RL-003 | 3 / 3 |
| RL-004 | 3 / 3 |
| RL-007 | 2 / 2 |
| RL-008 | 1 / 1 |
| RL-006 | 0 / 2 |

The two RL-006 rooms have **no 3D geometry** in the converted model, because the shared converter does not stream `IfcSpace` geometry. The banner says so: "2 elements fail or lack evidence · 0 highlighted; 2 have no 3D geometry in the model (listed only)".

- **Isolate affected model** shows only that model.
- **Show** selects the element and flies to it.
- **The element card** shows:
  - the current value (e.g. *(empty text)*, *none (property missing)*, *0 W*);
  - the expected value;
  - the reason;
  - where the value was read from (instance or type);
  - the model and rule versions.
- **The detail panel** shows:
  - the original requirement excerpt;
  - the responsible party (*"Not established by the documents; the Architecture model author is the natural owner"*);
  - a next action ("Ask the model author to correct 2 elements, and provide the evidence missing for 1 … Models are never changed here").

Screenshots 13–17.

---

## 5. Unresolved requirements: the limits are visible

| Requirement | How the platform handles it | Evidence |
|---|---|---|
| **FD30 against FD60** (fire strategy XLSX, rows 2 and 3) | Preserved as a conflict on the Requirements tab and under *Not validated by a rule*, with the next action "the project decides which requirement applies". Both rules stay drafts. Approval is refused while their questions are open (`CLARIFICATION_REQUIRED`) and, once those are resolved, while the conflict stands (`CONFLICT_UNRESOLVED`, unit test). | screenshots 05, 06, 18 |
| **FD60 on escape routes** | Capability `requires_additional_model_data`: no model property identifies escape-route doors. The draft rule cannot be approved. | 07, 18 |
| **Damper access for inspection** | `manual_review`: no rule; next action "inspection or a manual check by the responsible party". | 02, 18 |
| **Column fire resistance by calculation** | `specialised_capability`: no rule; next action "a specialist check outside the rule engine". | 02, 18 |

---

## 6. Version changes (dynamic behaviour)

All of this ran in the isolated test project. A **separate** corrected MEP version (`requirements/models/versions/HC-MEP-RQ-V2.ifc`) was used, written by `tools/pi-requirements-fixture-v2.mjs` with three asserted line changes:
- DB-02 → EL-0002;
- DB-03 → EL-0003;
- AHU-03 0 W → 2200 W.

The original fixture and the VTT models were not modified.

1. **Model version change makes results stale.** After MEP V2 was published in the (mock) ACC and synced, results were reported stale: *"model MEP has a newer version (V2) in ACC, not processed yet"* (unit test; fixed in this round, see §1). After processing, the run history compares V1 with V2.
2. **Approved rules run on the new version.** They ran on MEP V2 without being re-approved.
3. **Corrected properties turn fail into pass.**

   | Rule | MEP V1 | MEP V2 | Change |
   |---|---|---|---|
   | RL-003 | 1 pass / 3 fail | 4 / 0 | −3 fail |
   | RL-008 | 2 / 1 | 3 / 0 | −1 fail |
   | RL-007 | 2 fail | 2 fail | unchanged: V2 did not fix them |

4. **History is kept.** The V1 runs are still listed beside the V2 runs, with "−3 fail, +3 pass · models MEP V1 → MEP V2" (screenshot 19).
5. **Specification version change flags the rule for revalidation.**
   - RevD was published as version 2 of HC-BIM-Requirements.docx. Re-reading it changed **one** requirement (the panel requirement gained "in the format EL-NNNN"); the other 11 were unchanged.
   - RL-003 v1 became `requires_revalidation` (by `system`), and its results were marked stale.
   - Revalidation as the test operator: v2 added `pattern ^EL-[0-9]{4}$` and was previewed (4/4 pass on V2), submitted and approved. v1 is now `superseded`. The official v2 run passes 4/4.
   - Screenshots 04 and 12.

Evidence:
- `dynamic-model-version.json`
- `dynamic-specification-version.json`
- `dynamic-revalidation.json`

---

## 7. VTT migration assessment (22 requirements, previews only)

**Method:** `tools/pi-vtt-migration-assessment.mjs`.
- **Read-only:** it reads the Riverside · VTT converted models and the existing adapter results, and runs each generic rule through the product validator and engine exactly as a preview does.
- **Nothing written to Riverside:** no rule, run, finding or metadata file was created in Riverside. `riverside-vtt` has 0 rules, and the live test confirms its overview still has 25 activities and the 24/16/5/3 look-ahead.
- **Adapter unchanged:** the VTT adapter is not modified and continues to provide the existing results.

| Class | Count |
|---|---|
| Supported by the generic engine | **4** |
| Supported after configuration | **2** |
| Requires additional IFC data | **2** |
| Requires specialised capability | **10** |
| Requires manual review | **4** |

Results below are given as applicable / pass / fail.

| VTT requirement | Classification | VTT adapter | Generic preview |
|---|---|---|---|
| ARK/ELE/HVAC/STRUC-01 IFC schema | Specialised (model-level header) | Pass ×4 | — |
| ARK/ELE/HVAC/STRUC-02 Storeys and elevations | Specialised (±5 mm per named storey) | Pass / Fail 6/5/1 / Fail 7/6/1 / Fail 7/0/7 | — |
| ARK/STRUC-03 Project origin | Specialised (georeferencing) | Fail ×2 | — |
| ARK-04 IsExternal | Manual (envelope is a design judgement) | Manual 1630 | 1630 values: 474 TRUE, 1156 FALSE (same) |
| ARK-05 LoadBearing | Manual | Informational 1005 | 983 with a value, **22 empty** (insufficient) |
| ARK-06 Talo2000 classification | After configuration (metadata) | Manual 0/0/0 ("not checkable") | **12779 / 0 / 12779**: the model has no Talo2000 reference (only Uniformat, on 344 elements) and no Talo2000 property |
| ARK-07 Surface materials | Manual (comparison with the workbook) | Manual 0/0/0 | Presence: 308 / 234 / **74 spaces without WallCovering** |
| ELE-04 FI_Komponentti 01–05 | **Supported** | Pass 3477/3477/0 | **3477/3477/0 (identical)** |
| HVAC-04 FI_Komponentti 01–05 | **Supported** | Pass 47524/47524/0 | **47524/47524/0 (identical)** |
| ELE/HVAC-05 FI_Järjestelmä | Additional data (IfcSystem objects are not in the element extraction) | Manual | — |
| STRUC-04 IsExternal required | **Supported** | Fail 1633/1556/77 | **1633/1556/77 (identical)** |
| STRUC-05 LoadBearing | Manual | Informational 1533 | 1533 (1363 TRUE / 170 FALSE) |
| STRUC-06 Tekla name table | **Supported** | Fail 1635/1625/10 | **1635/1625/10 (identical)**: Roundbar1, Sideplate1, STAIR_BASE |
| STRUC-07 Assembly reference "?" | After configuration (needs a reviewer decision) | Manual 1591/0/0 | As written (`= "?"`): 1591/0/1591. Placeholder `(?)`: 1591/1591/0 |

**Differences explained:**
- **Identical where comparable.** Where both run the same check (ELE-04, HVAC-04, STRUC-04, STRUC-06), the generic counts are identical, including the failing elements.
- **ARK-05:** the adapter counts an empty LoadBearing as allowed, while the generic rule reports it as *insufficient evidence* instead of passing it silently.
- **ARK-06:** the adapter could not read classifications. The metadata extraction now can, and shows the information is **absent from the model** (a data gap, not a tool gap).
- **ARK-07:** the generic rule adds a presence check (74 spaces lack WallCovering); comparison against the materials workbook stays manual.
- **STRUC-07:** the specification puts Reference "?" on the assembly *type*. In the model, the only `IfcElementAssemblyType` carries no property sets, and every occurrence has a Tekla placeholder such as `O-0(?)`. Exact "?" passes none; the placeholder pattern passes all. Which reading is meant is a reviewer decision, so it was left unapproved.

The candidate generic rules for the supported items are recorded in `phase2.5.1-evidence/vtt-migration-assessment.json` (field `rule`), so a Riverside reviewer can create and approve them later. **No Riverside rule was created or approved.** The Riverside readiness baseline is unchanged.

---

## 8. Performance (Riverside · VTT federated models, 68,423 elements)

Measured on the development machine (Apple silicon, Node v22.22.3). Element data was never sent to the AI provider.

| Measurement | Result |
|---|---|
| **Model loading** (`elements.json`, server cache) | ARK 13,784 el. 67 ms · STRUC 3,617 el. 34 ms · ELE 3,487 el. 33 ms · HVAC 47,535 el. (115 MB JSON) **874 ms** |
| **Metadata extraction / property indexing** (types, materials, classifications, units, from the source IFC, no geometry) | ARK (82 MB IFC) **2.6 s** · STRUC 0.6 s · ELE 0.1 s · HVAC (344 MB IFC) **17.4 s**. It runs in a worker with progress and cancellation, once per model version. |
| **Property catalogue** (674 properties, 4 models) | 1.0–1.9 s first build, **5 ms** cached (new in this round) |
| **Single rule** | 2–36 ms on ARK, STRUC and ELE; **285 ms** for FI_Komponentti on HVAC (47,524 elements × 5 checks) |
| **Ten rules on the federated set** | **364 ms** (322 ms warm) |
| **Cached against uncached runs** | An unchanged rule and data return the stored run without execution (Harbourview: 7–16 ms for all six). Uncached figures are the engine timings above. |
| **Memory** | Assessment process peak **1.65 GB RSS** with all four metadata extractions in one process (HVAC extraction is the largest). Peak 1.06 GB on the sampler with rules and catalogue only. The dev server's metadata worker runs per model. |
| **UI responsiveness** (`riverside-vtt`, 68k elements) | Requirements tab **0.5 s** · Rule Library **0.9 s** (catalogue cached; 1.9 s on the first build after a restart) · Run History **0.08 s** |

Evidence:
- `phase2.5.1-evidence/vtt-migration-assessment.json` (`perf`)
- `phase2.5.1-evidence/ui-api-performance.json`

---

## 9. Agnosticism audit: the same 42 checks, original, Phase 2.4 and Phase 2.5.1

**Criteria:** unchanged. Only the path changed: the requirement checks now use the product (Requirement Intelligence on the MOCK ACC Harbourview project), with rules created **by hand** and run as **previews**. No AI and no approval are involved.

| | Working | Partially working | Failed | Not supported | Crashed |
|---|---|---|---|---|---|
| Original | 19 | 5 | 14 | 2 | 2 |
| Phase 2.4 | 24 | 5 | 7 | 6 | 0 |
| **Phase 2.5.1** | **28** | **4** | **5** | **5** | **0** |

**Changed in Phase 2.5.1:**

| # | Check | 2.4 | 2.5.1 | Detail |
|---|---|---|---|---|
| 9 | Material of column C1 (`IfcRelAssociatesMaterial "C32/40"`) | Not supported | **Working** | Read by the metadata extraction ("C32/40"), without reconverting geometry |
| 13 | Extract R1–R5 from a plain-English specification | Failed | **Working** | R1–R5 mandatory with entities and properties; R6 `manual_review`. Exchange format, storeys and coordinates are extracted but marked `unsupported` (model-level) |
| 14 | Execute checks for the five Harbourview requirements | Failed | **Working** | R1 1/1 fail · R2 0/3 · R3 2/1 · R4 3/1 · R5 0/2 (pass/fail). R1's applicability (ObjectType "Fire door …") is not stated by RevB and needs reviewer confirmation |
| 16 | Data needed for R1–R4 present | Partially working | **Working** | Now computed by the product (previews), not by hand; R5 included |

### The five mandatory generic requirement scenarios

| Scenario | Result |
|---|---|
| A Fire doors (defined applicability, empty vs missing vs unknown) | ✓ pass 1, fail 2, insufficient 1, not applicable 1 |
| B Panel asset ids (mapping, project-wide uniqueness, null) | ✓ 1 / 3 fail; after RevD, revalidated with a format pattern |
| C Manufacturer (instance **and** type level) | ✓ AHU-02 passes from its type object |
| D Room number (property mapping, empty vs missing) | ✓ 2 / 2 |
| E Column classification vs material | ✓ material names are not counted as classifications; OmniClass is not Uniclass |

**Still failing or not supported (unchanged from 2.4):**
- equipment schedules: the Granlund PDF parser, and the panel-schedule CSV;
- default clash rules on ARC/STR/MEP;
- 4-segment document numbers and the exchange-table dependency in Project Knowledge;
- RASCI and information-exchange tables;
- floor-name aliases;
- the VTT-only data-quality observations and storey correspondence.

Phase 2.5.1 was not meant to cover these. Full rows: `agnosticism-audit-comparison-2.5.1.json`.

---

## 10. Negative tests (16)

All are in `tests/requirements.test.mjs` unless stated.

| # | Case | Behaviour verified |
|---|---|---|
| 1 | Missing property | `fail` with "property missing" (D-03, F.01). Missing **source data** (metadata not extracted) gives `insufficient` |
| 2 | Zero | 0 W is a value: fails `≥ 1 kW`, and is not treated as missing |
| 3 | Empty | `""` fails `not_empty` with "empty value", shown as *(empty text)* |
| 4 | Units | 5500 W and 3 kW are compared with 1 kW after conversion; incompatible units give `error` |
| 5 | Ambiguous mapping | "identifier" on panels: `ambiguous: true`; nothing chosen. GlobalId mapping refused (400) |
| 6 | Conflicting requirements | FD30/FD60 preserved; approval blocked (`CONFLICT_UNRESOLVED`) until the project decides; a decided conflict disappears |
| 7 | Unsupported calculation | `specialised_capability`, no rule stored |
| 8 | No applicable elements | Preview status `no_applicable_elements`, not 100% |
| 9 | Unapproved rule | No official run and no findings |
| 10 | Invalid AI output | Rejected (`invalid rule`), not stored; the requirement's capability is unchanged |
| 11 | Prompt injection | The injected sentence is not extracted; the system prompt treats document text as data; no element data is in the request |
| 12 | Restricted document | Its requirements and conflict values are hidden from users without rights; export is refused (403) |
| 13 | Cross-project access | Another project sees no requirements and cannot read this project's runs |
| 14 | Model version change | Stale as soon as ACC has V2; rerun; history kept with the comparison |
| 15 | Requirement version change | RevD → `requires_revalidation`; the approved v1 is kept until v2 is approved |
| 16 | AI failure | 502, "create the rule by hand or retry"; nothing changed; manual creation works |

Also covered:
- approval without rights gives 403;
- approval with open questions or an unconfirmed mapping gives 409;
- ReDoS patterns are refused;
- test-version publishing without rights or outside the allow-list is refused.

---

## 11. Permissions

Every route is project-scoped (`x-pi-project`) and enforced on the server:
- **Reading** the requirements, rules, results and history of the active project needs no extra rights.
- **Changing anything needs administrator rights:** extraction, metadata, mappings, rules, approval, runs, capability correction and test versions.
- **Restricted documents** are hidden from users without rights.

**Limitation:** the signed-in Autodesk audit is still outstanding. Rights come from the local administrator session or `PI_ADMIN_KEY`, and approvals are attributed to that session, not to a named person. This is acceptable for the demonstration only; production use needs per-user ACC identity and roles.

---

## 12. Tests, build and browser checks

| Suite | Result |
|---|---|
| Project Intelligence unit tests | **108 / 108**: scenarios A–E end to end, the negative cases, and engine unit tests including the new operand, long-question, capability, conflict, staleness and test-version checks |
| Repository unit suite (`npm run test:unit`) | **3321 / 3322**. The one failure is the existing I-595 road-structure test (expects 23 structures, finds 22), already recorded in Phase 2.4; I-595 was not changed |
| Mocked browser tests | **16 / 16** (navigation now includes *Requirement Intelligence*) |
| Live browser tests (real ACC for Riverside; MOCK ACC for Harbourview) | **12 / 12**: the 11 existing tests plus **a new Phase 2.5.1 test**. It checks: approved rules, the review note, conflict and capabilities, highlighted set equals failed list, element card, *Not validated by a rule*, V1 → V2 history, and that Riverside has no rules and an unchanged overview |
| Lint | Clean for all JavaScript. The two existing `tsconfig` parse errors on the `.ts` specs remain |
| Production build (`vite build`) | Built in 29 s (into a scratch folder; `dist/` left as it was) |

---

## 13. Architecture

```
Specification documents (ACC / upload)            IFC models (ACC, converted once)
  │ parse (pdf/docx/xlsx/csv/txt)                    │ elements.json (geometry conversion, unchanged)
  ▼                                                  │ metadata.json (types, materials, classifications,
extract.mjs ── requirements (+definitions,           │                units; worker; METADATA_VERSION)
               conflicts, capability)                ▼
  │                                          catalogue.mjs (classes, properties, coverage, samples; cached)
  │                                                  │
  ├──► draft.mjs ── AI (requirement + catalogue, no element data) ── structured output
  │        └─ checkDraft: validateRule + catalogue checks → DRAFT + open questions
  ├──► visual editor (manual rules) ─────────────────┐
  ▼                                                  ▼
rules.mjs  validateRule (allowlist) ──► review: draft → pending_review → approved (authorised user)
           executeRule (deterministic) ◄── mappings (per project) ◄── suggestMappings
  │
  ▼
store.mjs  rq_documents · rq_requirements (revisions) · rq_rules (versions) · rq_mappings · rq_runs · rq_results · rq_audit
  │
  ├──► Validation Results / Run History (UI) ── viewer highlight / isolate / show element
  └──► derived(): auditFinding VF-<rule>-<model> (COMPUTED_FINDING) ──► Project Intelligence context
```

---

## 14. Remaining limitations

- **Model-level requirements** (IFC schema, storey names with elevations, georeferencing) are not expressible as element rules. They stay in the VTT adapter or are checked manually. A model-level rule type is the next step.
- **IfcSystem objects** (FI_Järjestelmä) are not extracted, so system requirements cannot be checked yet.
- **IfcSpace geometry** is not produced by the shared converter, which is used by Seagirt and was not changed. Failing rooms are listed and named but cannot be highlighted in 3D.
- **Not read by the metadata extraction:** material properties (`IfcMaterialProperties`), IFC2X3 `IfcClassificationNotation` and material-layer offsets.
- **Calculations, inspections and judgement** (fire resistance, access, envelope, load-bearing) are classified and routed to people, not automated.
- **Equipment schedules, clash tests and activity-model mapping:** not part of this phase. There is no equipment-schedule interpreter and no clash UI.
- **Named approval:** approvals come from the local administrator session; the signed-in Autodesk audit is still outstanding (demonstration only).
- **AI drafting:** tested on one fictional specification (11 requirements). Broader evaluation on real specifications is needed before relying on it. All drafts still need human review.
- **Truncated questions:** the six rules approved here were drafted before the 1,000-character limit and kept the 300-character text of their questions. Two questions lost their last few words: RL-007 and RL-008, both about identifying AHUs within IfcUnitaryEquipment. Both were resolved from the fixture evidence (all three units are PredefinedType `AIRHANDLER`), and both are recorded in the review log.
- **Model Audit Register label:** VF findings appear in the register as computed records (count 6), but the register row still reads "Not imported", because they are not an import.
- **VTT migration:** assessed and previewed only. No Riverside rules exist until a Riverside reviewer creates and approves them.

---

## 15. Screenshots (`phase2.5.1-screenshots/`)

| # | Screen |
|---|---|
| 01–02 | Requirements list; mandatory requirements with capability, review status and rules |
| 03 | Requirement source evidence, with the linked definition |
| 04 | Requirement changed in RevD (previous text) |
| 05 | Conflicting requirements FD30 / FD60 |
| 06–07 | AI-generated rules with open questions (FD30; escape route needs model data) |
| 08 | Rule preview, "not an official result" |
| 09 | Property mapping suggestions (coverage, samples, no GlobalId) |
| 10–11 | Approved Rule Library; rule review and approval record (questions → resolutions, approval note) |
| 12 | RL-003 revalidated as v2 after the specification change |
| 13 | Validation Results |
| 14 | Highlighted failed elements |
| 15 | Failed element investigation: isolate, show, element card |
| 16 | Column classification vs material (C2: "a material name is not a classification") |
| 17 | Rooms without 3D geometry, listed and not highlighted |
| 18 | Manual, specialised and unresolved requirements with next actions |
| 19 | Run History with the model version comparison (MEP V1 → V2) |
| 20 | Findings published to the Model Audit Register |
| 21 | Riverside · VTT Rule Library: no rules (read-only check) |

---

## 16. Deliverables

**Code:**
- `server/requirements/*`
- `server/metadataWorker.mjs`
- `src/views/requirements.js`
- changes in `server/api.mjs`, `server/store.mjs`, `server/intelligence.mjs`, `server/mockAcc.mjs`, `src/viewer/federatedViewer.js`, `src/model/roles.js`, `src/piDemo.js`, `src/views/views.css`

**Tools:**
- `tools/pi-requirements-fixture.mjs`
- `tools/pi-requirements-fixture-v2.mjs`
- `tools/pi-vtt-migration-assessment.mjs`
- `tools/pi-agnosticism-audit.mjs` (2.5.1 product path)

**Test data** (fictional):
- `scenario/agnostic-harbourview/requirements/` (models, the V2 version, RevC/RevD specifications, the fire-strategy XLSX)

**Tests:**
- `tests/requirements.test.mjs`
- `e2e/workspace.live.spec.ts` (Phase 2.5.1 test)
- navigation lists in `tests/roles.test.mjs` and `e2e/projectIntelligence.spec.ts`

**Documents:**
- this report
- `README.md` (Phase 2.5.1 section)
- `agnosticism-audit-results-2.5.1.json`
- `agnosticism-audit-comparison-2.5.1.json`
- `phase2.5.1-evidence/` (AI evaluation, review log, approval audit trail, official results, dynamic tests, unresolved requirements, VTT assessment, performance, requirements export)
- `phase2.5.1-screenshots/`

**Restrictions observed:**
- no Phase 2.5.2 or Phase 3 work;
- no equipment-schedule interpreter, full clash UI or ML;
- ACC documents and VTT models unchanged;
- no engineering dependency confirmed;
- no real-project rule approved;
- Riverside readiness unchanged;
- no AI-generated code executed;
- no emails;
- Seagirt and I-595 not changed in this phase (Seagirt's uncommitted working-tree changes predate it);
- nothing committed.
