# Phase 2.4 — Generic project onboarding and multi-project ACC integration: implementation report

8 Dec 2026. Priority 0 of `project-agnosticism-audit.md` is implemented.

**Acceptance criterion.** Onboarding an unrelated project (models, documents, schedules and supported readiness
intelligence) is now a **configuration exercise**. It was demonstrated end to end with the non-VTT Harbourview Clinic
fixture through the product's own UI and API, with no project-specific code.

**What remains out of scope.** **Generic automated engineering validation** (requirement extraction and execution,
equipment schedules, configurable clash tests) **is not part of this phase: it is the objective of Phase 2.5.**

**Multi-project ACC.** It was tested against a **MOCK ACC test integration**, because no second real ACC project is
available. **Live multi-project ACC access is therefore not proven**; only the live Riverside project was exercised
against real ACC.

**Not done in this phase:**
- nothing was committed, and ACC documents and the VTT models are unchanged;
- no engineering dependency was confirmed and no e-mail was sent;
- Phase 3 has not started.

## 1. What changed

### Architecture

```
                          ┌──────────────── one server, many projects ─────────────────┐
 Browser (x-pi-project) → │ api.mjs  resolve project (unknown id → 404) → project-scoped routes        │
                          │   ├─ project record (SQLite)  .acc = {hub, ACC project, folders, mock?}  │
                          │   ├─ projects/<id>/acc/       inventory · sync status · capability audit │
                          │   ├─ project settings         acc.models (registry) · acc.fileClassification · import.profiles │
                          │   ├─ projects/<id>/models/KEY converted IFC per ACC version (served at /models/cache/<id>/KEY/…) │
                          │   └─ access check per caller + ACC project (10-min cache; mock needs none)│
                          │ intelligence.mjs  registers (column mapping) · readiness · knowledge · mapping │
                          │   all callbacks take the project: getInventory(p) · getReadyModels(p) · readAccFile(…, p) │
                          └───────────────┬───────────────────────────────┬─────────────────────┘
                     real ACC (APS user / app token)            MOCK ACC test integration (PI_MOCK_ACC=on or tests)
                     Riverside · VTT, Riverside demo             Harbourview Clinic (MOCK), Isolation test B (MOCK)

 VTT adapter (isolated): server/adapters/vtt.mjs + server/vtt/* + tools/pi-vtt-*.mjs
   used only by the one-time migration of the old single mapping and by the offline VTT tools; never for another project.
```

### Code

**Multi-project ACC** (`server/api.mjs`, rewritten as project-scoped):
- a connection, inventory, classification, model registry, cache, sync state and capability audit per project;
- folder selection;
- a check that the caller's credentials can see the ACC project;
- a one-time migration of the old `acc-mapping.json` into the Riverside projects. The converted models are hard-linked,
  not reconverted; the legacy files stay for the offline VTT tools.

**VTT out of shared runtime:**
- `config.PRIMARY_MODELS` and `DATASET` moved to `server/adapters/vtt.mjs`;
- `inventory.mjs` no longer knows any file name;
- `/models` lists every IFC file of the project as a candidate;
- prepare converts any configured model;
- the generic PDF reader moved out of `server/vtt` (`server/pdfText.mjs`).

**Model registry.** `PUT /models` accepts any number of models, any codes (`[A-Za-z][A-Za-z0-9_-]{0,15}`), several per
discipline, custom disciplines and an optional reference model.

**Generic model use:**
- the viewer's colours, X-ray, legend and level reference come from each model's discipline and reference flag;
- the Overview's model buttons and "n / m models" come from the project's models;
- activity → model proposals use discipline families and the reference model's storeys (`modelMapping.mjs`), not
  ARK/ELE/HVAC.

**Crash fixes.** `storeyCorrespondence` and `dataQualityObservations` (VTT adapter) return "not applicable" instead of
crashing.

**Schedule and register import with column mapping** (`registers.mjs`, `intelligence.mjs`):
- suggestions from aliases;
- manual mapping, or a fixed value for every row;
- date formats (auto, YYYY-MM-DD, DD/MM/YYYY, MM/DD/YYYY, DD-MMM-YY);
- P6-style predecessor cleaning ("A1010: FS");
- the original row kept as `sourceValues`, so nothing is discarded;
- preview, duplicate and row errors;
- re-import update detection;
- saved templates per project;
- import directly from a file in the project's ACC inventory.

The activity-ID pattern now accepts A1010 and similar. Import needs configuration rights.

**Knowledge:**
- the inventory and file reads are per project;
- a file category set in Project setup takes precedence: a person's override › the project's saved rules › the
  setup suggestion › the default rules;
- RASCI matrices, information-exchange tables and equipment schedules are **named as "Structure recognised but not
  supported yet"**;
- record ids may be document numbers (HC-MEP-SCH-0001) and P6 ids (A1010).

**Onboarding helpers** (`server/onboarding.mjs`):
- file categories: BIM model, specification, governance, information delivery plan, construction schedule, equipment
  schedule, coordination record, engineering document, other reference, not processable;
- the processing limitation of each format;
- discipline and code suggestions from the folder and file name.

**Progressive intelligence.** `GET /onboarding/summary` states each capability as available, needs information or not
supported, using only what the project has.

**UI:**
- **Administration › Project setup**, an 8-step wizard: project, ACC, files, models, process, schedules, knowledge,
  summary;
- "New project (guided setup)" in Settings;
- project-scoped ACC status;
- generic model labels.

**Mock ACC** (`server/mockAcc.mjs`):
- the Harbourview files as an ACC hub, plus an "Isolation test B" project with the same IFC GlobalIds and activity ids;
- labelled MOCK in every hub, project, file provenance and badge;
- enabled only by tests or `PI_MOCK_ACC=on`.

**Tools:**
- `tools/pi-agnosticism-audit.mjs` (product paths and `--out`);
- `tools/pi-agnostic-fixture.mjs` (adds `HC-Activity-Links.csv`, the client's own activity links using P6 ids;
  existing fixture files are unchanged);
- `tools/pi-acc-check.mjs` (`--project`).

### Riverside preserved

The migration gave `riverside` and `riverside-vtt` their own connection (the same ACC project) and the VTT model
registry (ARK reference, STRUC, ELE, HVAC). The converted models were linked without reconversion. Checked afterwards:
- Riverside · VTT readiness 13 / 6 / 4 / 2 (25 activities);
- the 4 models ready, and the saved Level_02 view;
- knowledge: 285 relationships;
- the 2.3.1 classification rules are still in force;
- the live browser suite: 10 + 1 checks pass.

## 2. Harbourview Clinic demonstration (MOCK ACC)

The project was onboarded in the browser (screenshots 01–13 and 14–20) and in `tests/onboarding.test.mjs`. **No
source document was reshaped.**

| Step | Result |
|---|---|
| 1 Create the project | "Harbourview Clinic", Healthcare, Europe/London, scenario date 20 Feb 2027, 6-week look-ahead |
| 2 Connect ACC | "Harbourview Clinic (MOCK ACC)" chosen from the MOCK hub; folders browsable; no other project changed |
| 3 Discover and classify | 16 files: 3 BIM models, specification, 5 governance, delivery plan, programme, equipment schedules, 1 **not processable** (`.rvt`: "Native authoring file … export an IFC"). The AHU PDF was overridden to "equipment schedule" by hand. |
| 4 Configure models | ARC (Architecture, reference), STR (Structural), MEP (MEP / Building Services): codes and disciplines suggested from folders and names, editable |
| 5 Process and federate | All 3 converted; elements 4/13, 4/9 and 11/15 with geometry; IFC4; "local only" coordinates. Alignment: units, site, storeys and coordinates pass. **Plan extent fails** (the fixture's spaces have no geometry), and this is reported, not corrected. |
| 6 Schedules | P6 export: columns suggested (Activity ID, Activity Name, Start, Finish, Original Duration, Predecessors); WBS → Level/zone; fixed Discipline and Team; **A1010 and A1020 kept**; saved as the template "P6 CSV export" (re-offered for files with the same columns); re-import detected as unchanged. MIDP imported as is. Activity links (Link Ref / Task ID / Needs (type) / Needs (ref) / Gate / Notes) mapped by hand. |
| 8 Readiness | 2 activities: **A1010 Blocked** (HC-MEP-SCH-0001 only Submitted; action "Agree a delivery date for HC-MEP-SCH-0001 with Services."), A1020 Passes |
| 7 Organisation | 4 people (staff list), reporting lines (org chart), escalation rule. **RASCI and exchange tables are named as unsupported.** No responsibility is invented for HC-MEP-SCH-0001; "Supplier role" shows as a missing contact. |
| 13 Switching | Harbourview ↔ Riverside · VTT in the same browser: separate models (ARC/STR/MEP vs ARK/STRUC/ELE/HVAC), separate readiness, separate knowledge |
| 15 VTT modules | `storeyCorrespondence` and `dataQualityObservations` return "not applicable"; no crash |

## 3. Isolation and permission tests

From `tests/onboarding.test.mjs` (MOCK ACC; all pass):

| Requirement | Verified by |
|---|---|
| Project A cannot read project B's documents | A's ACC item id with B's project → 404 (`ITEM_NOT_IN_PROJECT`) |
| Converted models are per project; identical GlobalIds do not collide | Both projects convert the same MEP IFC (same GlobalIds), stored in `projects/<id>/models/…`; different URLs; A's key under B's path → 404 |
| Identical activity ids do not collide | A1010 imported in both; each project returns its own discipline |
| Background jobs use the project | Jobs keyed by project and version; each project's models become ready in its own folder |
| Knowledge queries are project-scoped | B shows 0 people after A's governance sync |
| Unknown project ids are refused | `x-pi-project: no-such-project` → 404 |
| Configuration needs rights, whatever project is selected | PUT/DELETE connection, PUT models, PUT files classification, register import → 403 without rights |
| ACC credentials and tokens | Never sent to the browser (unchanged). Access to a project's ACC project is re-checked against the caller's credentials (listed in its hub), cached for 10 minutes. |
| Riverside unchanged by onboarding another project | Live test "Phase 2.4 …" and the existing live suite |

**Signed-in Autodesk permission audit: still not done.**
- The server runs with the app token (`APS_AUTH_MODE=app`), and no user sign-in was available.
- With the app token, every user shares the integration's access. Per-project ACC access is checked for the
  integration, not per person.
- **The deployment remains restricted to demonstration use.**

## 4. Before / after: the 42-check agnosticism audit

Same fixture, same checks.

| | Before | After |
|---|---|---|
| Working | 19 | **24** |
| Partially working | 5 | 5 |
| Failed | 14 | **7** |
| Unsupported | 2 | **6** |
| Crashed | 2 | **0** |

All Priority 0 checks now work:
- model discovery and conversion;
- mapping proposals;
- schedule import, with a mapping and A1010 ids;
- the crashes (now a clear "not applicable").

The remaining failures and unsupported items are Priority 1 or 2 by design.

Raw results:
- `agnosticism-audit-results.json` (before);
- `agnosticism-audit-results-2.4.json` (after);
- `agnosticism-audit-comparison-2.4.json`.

**Method changes.** Some checks run through the product path. These are the ones whose capability now exists in the
product: model discovery, the P6 preview with a configured mapping, and the VTT functions' "not applicable" answers.
RASCI and exchange tables are counted as Unsupported because the product now states that. No fixture file was changed,
and no acceptance criterion was weakened.

| # | Area | Check | Before | After | P0? | Evidence after (abridged) |
|---|---|---|---|---|---|---|
| 1 | discovery | inventory record per file (kind, discipline, CDE state) | Partially working | Partially working | P0 | HC-ARC-M3-0001.ifc: kind=IFC model, discipline=Architecture (folder), cde=WIP; HC-STR-M3-0001.ifc: kind=IFC model, discipline=Structural (folder), cde=WIP; HC-MEP-M3-0001.ifc: kind=IFC model, discipline=MEP / Building… |
| 2 | discovery | locate the project's IFC models for conversion (locatePrimaryModels) | Failed | **Working** | P0 | Product path: 3 IFC candidates discovered in the (MOCK) ACC project; configured as ARC (Architecture) ready, STR (Structural) ready, MEP (MEP / Building Services) ready through PUT /models and POST /models/CODE/prepar… |
| 3 | ifc | convert HC-ARC-M3-0001.ifc | Working | Working |  | 13 elements, 4 with geometry; classes IfcWall, IfcDoor, IfcSpace, IfcSite, IfcBuildingStorey, IfcBuilding; property sets read: Pset_DoorCommon |
| 4 | levels | storeys of ARC | Working | Working |  | Ground Floor @ 0 (4 elements); First Floor @ 4.2 (0 elements); Roof @ 8.4 (0 elements) |
| 5 | ifc | convert HC-STR-M3-0001.ifc | Working | Working |  | 9 elements, 4 with geometry; classes IfcBeam, IfcSlab, IfcColumn, IfcSite, IfcBuildingStorey, IfcBuilding; property sets read: none |
| 6 | levels | storeys of STR | Working | Working |  | Ground Floor @ 0 (3 elements); First Floor @ 4.2 (1 elements); Roof @ 8.4 (0 elements) |
| 7 | ifc | convert HC-MEP-M3-0001.ifc | Working | Working |  | 15 elements, 11 with geometry; classes IfcDuctSegment, IfcCableCarrierSegment, IfcPipeSegment, IfcPump, IfcElectricDistributionBoard, IfcDamper, IfcUnitaryEquipment, IfcSite, IfcBuildingStorey, IfcBuilding; property s… |
| 8 | levels | storeys of MEP | Working | Working |  | 00 Ground @ 0 (7 elements); 01 First @ 4.2 (4 elements) |
| 9 | ifc | material of column C1 (IfcRelAssociatesMaterial "C32/40" in the file) | Unsupported | Unsupported |  | The converter keeps attributes and property / quantity sets only; materials (IfcRelAssociatesMaterial) and classification references (IfcRelAssociatesClassification) are not extracted. |
| 10 | federation | alignment checks across non-VTT model codes | Working | Working |  | units: pass; georef: info; site: pass; extent: fail; storeys: pass; sharedElements: info; markers: info; precision: pass |
| 11 | levels | storeyCorrespondence (VTT model module) with codes ARC/STR/MEP | Crashed | **Unsupported** | P0 | VTT adapter: needs the VTT architectural model (code ARK); not applicable to this project. |
| 12 | requirements | extract R1–R5 (+ schema, storeys, coordinates) from a plain-English specification | Failed | Failed |  | 0 requirement(s) extracted: none. specRequirements looks only for the VTT specifications' own phrases ("IFC-version", "Level names … +12,345", "Origin …", "IsExternal", "FI_Komponentti …"). |
| 13 | requirements | execute checks for the five Harbourview requirements | Failed | Failed |  | 0 check(s) ran. Checks are dispatched on the requirement number of a VTT requirement (checks.mjs), not on the requirement's content; none exists for fire rating, unique asset ID, manufacturer, room number or material. |
| 14 | requirements | platform data-quality observations on non-VTT models | Crashed | **Unsupported** | P0 | VTT adapter: needs the VTT models ARK, ELE, HVAC; not applicable to this project. |
| 15 | requirements | data needed for R1–R4 is present in the converted elements (manual computation, not a product feature) | Partially working | Partially working |  | R1 fire doors without FireRating: D-G02 (fire-rated identified only from ObjectType text: an assumption); R2 boards missing/duplicate AssetID: missing DB-F1; duplicates EL-0001; R3 equipment without Manufacturer: AHU-… |
| 16 | schedules | parseDeviceSchedule on a non-Granlund PDF schedule | Failed | Failed |  | 0 devices found (the parser expects Granlund lines such as "301 TK 01 …" and Finnish labels Sijainti / Valmistaja / Liitäntäteho). |
| 17 | schedules | Excel schedule with title rows and three sheet layouts (generic table parser) | Partially working | Partially working |  | 3 table block(s); headers read as: [worksheet "AHUs"] Harbourview Clinic - Air Handling Unit Schedule (Rev C) ; [worksheet "Pumps"] Pump schedule ; [worksheet "Fire dampers"] Fire damper schedule. Interpreted as: noth… |
| 18 | schedules | electrical panel schedule CSV | Failed | Failed |  | Parsed as a table (Panel ID \| Rating (A) \| Fed From \| Room \| Asset Tag), interpreted as nothing; not matched to IFC boards. |
| 19 | clashes | default CLASH_RULES on ARC/STR/MEP | Failed | Failed |  | 0 results; tray-duct: model not available; tray-pipe: model not available; ele-beam: model not available; duct-struct: model not available (rules name model codes ELE/HVAC/STRUC) |
| 20 | clashes | custom coordination tests passed as data to detectClashes (no code change, but no UI/config to supply them) | Working | Working |  | duct-beam: SA duct 400x300 × B1 → structural_intersection (not verifiable: opening elements have no extracted geometry); pipe-column: LTHW flow 54 × C1 → structural_intersection (not verifiable: opening elements have … |
| 21 | mapping | propose a model mapping for HC-1010 (Mechanical, First Floor) | Failed | **Working** | P0 | [{"code":"MEP","storey":"01 First","classes":["IfcUnitaryEquipment"]}] |
| 22 | mapping | propose a model mapping for HC-1020 (HVAC, Ground Floor) | Failed | **Working** | P0 | [{"code":"MEP","storey":"00 Ground","classes":["IfcDuctSegment","IfcDamper"]}] |
| 23 | partial data | project with no registers: no readiness invented | Working | Working |  | status 200; summary {"activities":0,"PASSES":0,"AT_RISK":0,"BLOCKED":0,"INSUFFICIENT_EVIDENCE":0} |
| 24 | partial data | project with no documents: no responsibilities invented | Working | Working |  | people 0, reporting 0 |
| 25 | schedule import | preview HC-P6-export.csv | Failed | **Working** | P0 | status 200; with a column mapping; valid 2, rejected 0, ids A1010, A1020; {"fileErrors":[],"errors":[]} |
| 26 | schedule import | preview HC-schedule-template-shape.csv | Failed | **Working** | P0 | status 200; valid 2, rejected 0, ids A1010, A1020; {"fileErrors":[],"errors":[]} |
| 27 | schedule import | import HC-schedule-reshaped-ids.csv (after reshaping to the template and IDs to LETTERS-DIGITS) | Working | Working |  | {"importId":1,"importedAt":"2026-12-08T02:49:23.149Z","created":2,"updated":0,"unchanged":0,"rejected":0} |
| 28 | schedule import | import HC-MIDP.csv (after reshaping to the template and IDs to LETTERS-DIGITS) | Working | Working |  | {"importId":2,"importedAt":"2026-12-08T02:49:23.150Z","created":2,"updated":0,"unchanged":0,"rejected":0} |
| 29 | schedule import | import HC-Activity-Prerequisites.csv (after reshaping to the template and IDs to LETTERS-DIGITS) | Working | Working |  | {"importId":3,"importedAt":"2026-12-08T02:49:23.150Z","created":2,"updated":0,"unchanged":0,"rejected":0} |
| 30 | readiness | readiness on reshaped Harbourview registers | Working | Working |  | {"activities":2,"PASSES":1,"AT_RISK":0,"BLOCKED":1,"INSUFFICIENT_EVIDENCE":0} |
| 31 | readiness | HC-1010 explanation and recommended action | Working | Working |  | BLOCKED: 1 mandatory prerequisite is outstanding without a credible recovery before 2027-03-01. · actions: Agree a delivery date for HC-MEP-SCH-0001 with Services. |
| 32 | knowledge | read HC-Escalation.csv | Working | Working |  | Project governance (not approved); interpreters: communication-matrix; relationships 3; header: Situation,First Point of Contact,Escalate To,Trigger |
| 33 | knowledge | read HC-Information-Exchange.csv | Failed | **Unsupported** |  | Structure recognised but not supported yet: information-exchange table (supplier / receiver columns are not mapped yet); interpreters: none; relationships 0; header: Exchange Ref,Information,Supplier,Receiver,Supplied… |
| 34 | knowledge | read HC-Org-Chart.csv | Working | Working |  | Project governance (not approved); interpreters: organisation; relationships 2; header: Position,Line Manager,Reporting Type |
| 35 | knowledge | read HC-RASCI.csv | Failed | **Unsupported** |  | Structure recognised but not supported yet: RASCI responsibility matrix (the "Support" column has no equivalent yet); interpreters: none; relationships 0; header: Deliverable,Lead (R),Sign-off (A),Support (S),Consult … |
| 36 | knowledge | read HC-Team-Directory.csv | Working | Working |  | Project governance (not approved); interpreters: contact-directory; relationships 12; header: Staff No.,Full Name,Position,Department,Email |
| 37 | knowledge | organisation from Harbourview documents | Partially working | Partially working |  | people 4, roles 5, reporting 2 (Structural engineer→Project director [-]; Building services engineer→Project director [-]), RACI rows 0, rules 1 |
| 38 | knowledge | responsibility for HC-MEP-SCH-0001 (a 4-segment document number) | Failed | Failed |  | {"responsible":[],"accountable":[],"providers":[],"procedure":null} |
| 39 | knowledge | location aliases for "Ground Floor"/"00 Ground" style names | Unsupported | Unsupported |  | 0 alias proposals; floorPair() only recognises "Level N" vs "Level_0N". |
| 40 | knowledge | missing contacts and conflicts | Partially working | Partially working |  | missing contacts: Supplier role; conflicts 0 |
| 41 | knowledge | information dependency HC-MEP-SCH-0001 → TQ-007 from the exchange table | Failed | Failed |  | {"up":[],"down":["HC-1010","HC-1020"]} |
| 42 | isolation | Harbourview projects are separate stores | Working | Working |  | harbourview-clinic (project), harbourview-models-only (project) |

## 5. Remaining Priority 1 and Priority 2 limitations

**Phase 2.5 (Priority 1):**
- **Requirements.** Generic requirement extraction and execution: 0 of the 5 Harbourview requirements run; the data
  for R1–R4 is present.
- **Converter.** It does not extract materials or classification references (R5).
- **Equipment schedules.** There is no structured extraction. The Excel title rows are still taken as headers in
  knowledge parsing.
- **Clash tests.** They are not configurable or runnable in the application (the engine accepts them as data).

**Priority 2:**
- **Governance tables.** RASCI and information-exchange tables are named but not read.
- **Location aliases.** They are only proposed for "Level N" names.
- **Alignment.** There is no alignment or calibration UI. A misaligned federation is reported only. One map
  projection is implemented.
- **Permissions.** Per-user ACC permission enforcement, and the signed-in capability audit, are not done (demo-only
  deployment).
- **Native schedule formats.** XER and MPP are not read; CSV or Excel exports are mapped instead.
- **Folder labels.** Documents processed before this phase keep their old folder label until reprocessed.

## 6. Tests and build

| Suite | Result |
|---|---|
| Project Intelligence unit tests | **105 / 105**, including 4 new onboarding, isolation, permission and migration tests |
| Repository unit suite | **3318 / 3319**. The one failure is the existing I-595 road-structure test. |
| Mocked end-to-end | **16 / 16** |
| Live end-to-end (real ACC for Riverside; MOCK ACC for Harbourview) | **11 / 11** (10 existing + the Phase 2.4 test) |
| Lint | Clean, apart from the 2 existing tsconfig errors on the `.ts` specs |
| Production build | Built in 30 s |

## 7. Updated effort estimates

| Work | Estimate (engineer-days, ±30%) |
|---|---|
| **Phase 2.5, generic validation (Priority 1):** rule engine, converter materials and classifications, requirement → rule drafting, clash tests as configuration, equipment-schedule interpreter | 31–46 (unchanged) |
| **Priority 2:** knowledge vocabulary (RASCI, exchange, aliases for any naming); alignment and calibration; native XER/MPP; per-user ACC permissions and the signed-in audit; making the VTT evidence drawers generic | 22–36 (partly reduced: VTT runtime separation done; native schedule import added) |
| **First real-project pilot:** onboarding, issue fixing, mapping templates | 5–10 |
| **Live multi-project ACC verification:** a second real ACC project, signed-in users | 2–3 (needs access) |

## 8. Deliverables

| Deliverable | Where |
|---|---|
| This report | `docs/phase2.4-report.md` |
| Real-project onboarding guide | `docs/onboarding-guide.md` |
| Screenshots | `docs/phase2.4-screenshots/`: onboarding steps 01–13, schedule mapping 07–11, Harbourview 14–16 and 19–20, Riverside 17–18 |
| Audit before/after | Section 4, and `docs/agnosticism-audit-*.json` |
| Tests | `tests/onboarding.test.mjs`; `e2e/workspace.live.spec.ts` ("Phase 2.4 …") |
