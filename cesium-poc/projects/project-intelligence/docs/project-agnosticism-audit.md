# SuperDNA Project Intelligence — Project Agnosticism Audit (before Phase 3)

8 Dec 2026. A source-code and architecture audit, plus a run of the unchanged engine against a new non-VTT fixture.
No production code was changed, nothing was written to ACC, the VTT models were not touched, no engineering
dependency was confirmed and nothing was committed.

Line numbers refer to the working tree on 8 Dec 2026. Paths are relative to `cesium-poc/`. `PI` means
`projects/project-intelligence`.

## 1. Answer in one paragraph

**Adding a new client's project today still requires software development.**
- **Generic layers.** These would work with configuration and mapping:
  - the platform shell, per-project stores and isolation;
  - the register data model and readiness engine;
  - the knowledge graph, validation workflow and audit trail;
  - document classification and the governance-table reader;
  - the IFC converter and model index;
  - the federation checks;
  - the geometric clash *engine*.
- **Barriers.** In front of those layers sit three hard barriers:
  1. **Only the four VTT IFC file names can be converted and shown in the app**
     (`PI/server/config.mjs:19-24`, `PI/server/inventory.mjs:156-169`, `PI/server/api.mjs:316,331-335`).
  2. **Each server links one ACC project** (a single `acc-mapping.json`, `PI/server/api.mjs:78,105,150`).
  3. **The engineering intelligence is a VTT adapter, not a product capability:**
     - the requirement extraction, model checks and equipment-schedule parser are written for the VTT and Granlund
       documents and the Finnish property sets;
     - the clash rules name the VTT model codes;
     - all of it runs only in an offline tool (`tools/pi-vtt-extract.mjs`), whose output is a precomputed dataset
       (`PI/scenario/vtt/reconciled.json`).
- **The fixture test.** Against the non-VTT fixture, the engine could not:
  - convert the models through the app;
  - extract or execute a single one of the five plain-English requirements;
  - read the equipment schedules;
  - propose an activity-to-model mapping;
  - import a P6-style schedule without reshaping it.

  Once the data was reshaped by hand into the template, readiness, governance contacts, escalation, reporting lines,
  isolation and custom clash tests (passed as data) worked.

## 2. Hardcoded production dependencies (deliverable 3)

"Production" means code the running application or its tools execute. The demonstration fixtures and regression
tests are listed separately in section 2.2.

### 2.1 In production logic

| # | Dependency | Where | Effect on a new project |
|---|---|---|---|
| 1 | The four VTT IFC file names are the only convertible models | `PI/server/config.mjs:19-24`; matched by exact name in `PI/server/inventory.mjs:89,156-169`; `PI/server/api.mjs:316` (models list), `331-335` (prepare refuses anything else) | **Blocker.** No other IFC can be converted or viewed in the app. |
| 2 | Dataset variant check ("NordicLCA", "office/concrete/buildingpermit") | `PI/server/config.mjs:32-36`; `PI/server/inventory.mjs:73-82` | Harmless ("unstated"), but VTT-specific. |
| 3 | Default ACC project name "Project Intelligence POC" | `PI/server/config.mjs:14,41` | Only a suggestion (`PI_ACC_PROJECT_NAME` overrides it). |
| 4 | One ACC mapping and one inventory per server | `PI/server/api.mjs:78` (single `paths.mapping/inventory`), `105,150`; `PI/server/intelligence.mjs:134-138` (a project is linked only if it equals the one current mapping) | **Blocker** for running two clients on one server. |
| 5 | Model codes ARK / STRUC / ELE / HVAC | `PI/src/viewer/federatedViewer.js:27-29,35`; `PI/src/ui/viewerPanel.js:53,104`; `PI/src/views/overview.js:17`; `PI/src/views/models.js:107`; `PI/src/model/readiness.js:18`; `PI/server/modelIndex.mjs:152` (federation reference defaults to ARK, falls back to the first model) | Other codes get grey colours and no discipline filter; levels are taken from "ARK" or the first model. |
| 6 | Activity → model scope rules by discipline name and VTT code | `PI/server/modelMapping.mjs:56-70` (Electrical→ELE, HVAC→HVAC, …), `79-88` (ARK storey as the reference) | Fails for "Mechanical", "Building Services", or any other model code (fixture: "No model scope rule…"). |
| 7 | VTT requirement extraction: VTT phrases and the codes ARK/STRUC/ELE/HVAC | `PI/server/vtt/documents.mjs:126-175` (e.g. `133` "IFC-version", `107` level format with a decimal comma, `139-140` ETRS-GK25 origin, `141-173` per-code branches, `168-172` FI_Komponentti / FI_Järjestelmä) | **0 requirements** from a plain-English specification. |
| 8 | VTT model checks dispatched on the requirement **number** | `PI/server/vtt/checks.mjs:31-99` (`n === 1 … 7`, with `req.model === 'STRUC'/'ARK'/'ELE'/'HVAC'`); `95` FI_Komponentti | No check can run for a new requirement without a new function. |
| 9 | Data-quality observations on VTT codes, storeys and Finnish property sets | `PI/server/vtt/checks.mjs:116-142` (`models.ELE`, `models.ARK`, `models.HVAC`, `Level_02`, `Level_03`, `FI_Tekninen.Nimellisvirta`, `FI_Sijainti`, "Laitetunnus, yksilöllinen") | Crashes on other model codes (fixture). |
| 10 | Granlund schedule parser: Finnish labels, VTT device-ID grammar, Finnish rating kinds | `PI/server/vtt/documents.mjs:34-53` (units, `DEVICE_RE`, `liitäntäteho`, `ilmavirta`…), `59-99` (`Sijainti`, `Valmistaja`, `Office_concrete_.*\.xlsx`) | **0 devices** from a non-Granlund schedule. |
| 11 | Clash rules name the VTT codes; the suspension-rail exception is Finnish | `PI/server/vtt/clashes.mjs:19-28`, `77` (`/ripustuskisko/`) | Default rules skip ("model not available"). The engine itself is generic (section 5). |
| 12 | Storey correspondence requires a model coded ARK | `PI/server/vtt/model.mjs:14,31-34` | Crashes on other codes (fixture). |
| 13 | VTT provenance labels on all models | `PI/server/api.mjs:324,366` (`VTT_SOURCE`); `PI/src/model/provenance.js:9-28`; `PI/src/ui/evidence.js:12-13`; `PI/src/ui/viewerPanel.js:54` (footnote "VTT NordicLCA geometry") | Wrong labelling for another client's models. |
| 14 | Activity ID format `^[A-Z]+-\d+$` | `PI/src/model/schema.js:37` | Rejects P6-style IDs such as `A1010` (fixture). |
| 15 | Register import accepts only the template headers (or keys) | `PI/server/registers.mjs:97-106` | A native P6 export is refused: 6 required columns are reported missing (fixture). |
| 16 | Knowledge record IDs: at most 3 hyphenated segments; a fixed prefix → kind table | `PI/server/knowledge/interpret.mjs:13`; `PI/server/knowledge/service.mjs:30,287` (ACT/DEL/RV/CL/PO/DI/AF/MT) | Document numbers such as `HC-MEP-SCH-0001` are not recognised as records by the knowledge layer. |
| 17 | Floor aliases only for "Level N" vs "Level_0N" | `PI/server/knowledge/service.mjs:224-229,256-260` | No alias for "Ground Floor" / "00 Ground" (fixture). |
| 18 | Governance vocabulary (English synonyms; no RASCI; the group heuristic) | `PI/server/knowledge/interpret.mjs:18,33-160`; `PI/server/knowledge/service.mjs:31` (TRIGGER_WORDS), `189-197` | RASCI and "Supplier / Receiver / Supplied Item" tables are not recognised (fixture). |
| 19 | Default document classification: the "Project Standards" folder | `PI/server/knowledge/routes.mjs:47-53` | Configurable per project (2.3.1); the default is VTT-folder-shaped. |
| 20 | Project-specific branches on `fixture === 'vtt'` | `PI/server/intelligence.mjs:329-330`; `PI/src/views/intelligence.js:229`; `PI/src/views/delivery.js:89`; `PI/src/views/reconciliation.js:21-31` | The evidence drawers, reconciliation report and review pack exist only for the VTT demo. |
| 21 | UI defaults to Riverside records | `PI/src/views/knowledge.js:117` ("Mechanical design lead"), `177` ("DI-001") | Falls back to the first item. Cosmetic. |
| 22 | AI prompt examples use Riverside IDs | `PI/server/knowledge/ai.mjs:41` | Examples only. Minor. |
| 23 | Georeferencing projection: only EPSG:26985 (Maryland) is implemented | `shared/server/ifc/georef.mjs:21-23,85` | PI shows local coordinates only. Models in different frames cannot be aligned (no calibration in PI). |
| 24 | Shared converter reads `SuperDNA_PowerNetwork` | `shared/server/ifc/convert.mjs:309` | Harmless (from another app). |
| 25 | Materials and classification references are not extracted | `shared/server/ifc/convert.mjs:67-84,293-305` (property and quantity sets only) | Requirements on materials (e.g. "columns must have a material classification") or on Uniclass/OmniClass codes cannot be checked. |
| 26 | Start-up: a legacy demo store becomes the Riverside project; the `scenario/load` default is Riverside | `PI/server/intelligence.mjs:111,496` | Demo convenience only. |

### 2.2 Legitimate fixtures and tests (not production logic)

These are labelled demonstration data:
- `PI/scenario/riverside.mjs`, `northgate.mjs`, `fixtures.mjs`;
- `PI/scenario/vtt/*.json`;
- `PI/scenario/knowledge-tests/*`;
- `PI/registers/samples|vtt-reconciled`;
- `PI/server/vtt/reconcile.mjs` (it builds the VTT-reconciled dataset; 42 VTT references, e.g. `54,97-110,202-208`);
- the `tools/pi-vtt-*.mjs` tools;
- all tests.

`server/vtt/reconcile.mjs` sits under `server/`, but it is a dataset generator, not runtime logic.

## 3. Capability classification matrix (deliverable 2)

A = fully reusable · B = reusable through project configuration · C = needs manual mapping or validation ·
D = needs new development for a different dataset · E = not currently supported.

| Capability | Class | Evidence and reason |
|---|---|---|
| ACC project discovery and onboarding | **D** | Discovery and the picker are generic (`PI/src/views/accSetup.js:32-57,93-102`; hub/project/item ids discovered at run time, `config.mjs:4-7`). But one mapping per server (#4), and model conversion is limited to the VTT names (#1). |
| Authentication and project permissions | **C** | APS app or user token (`PI/server/api.mjs:5-6,421`); server-side configuration rights (`PI/server/intelligence.mjs:67-78`). Per-user ACC permissions are not mirrored, and the signed-in capability audit is outstanding (2.3.1 report §5). |
| File discovery and classification | **B** | Recursive inventory, CDE state, discipline and kind (`PI/server/inventory.mjs:19-71,118-150`). Knowledge classification rules are per project (`PI/server/knowledge/routes.mjs:47-75`). Discipline detection missed "Structure" and "Building Services" folders (fixture). |
| IFC conversion and property extraction | **A** (converter) / **D** (in the app) | The `convertIfc` converter is generic: it read all three fixture models, with property and quantity sets. Not extracted: materials, classifications, property units (#25). In the app it runs only for the VTT names (#1). |
| Model federation and coordinate alignment | **B / C** | `analyseFederation` ran on ARC/STR/MEP (`PI/server/modelIndex.mjs:152-…`). There is no alignment correction or calibration; one projection only (#23). |
| Level and location identification | **C** | The model index reads storeys and elevations generically (fixture: all storeys found). VTT storey correspondence needs ARK (#12). Activity-to-storey matching is by name or ARK elevation (#6). Aliases only for "Level N" (#17). |
| PDF, DOCX, CSV and Excel parsing | **A** | `PI/server/knowledge/parse.mjs` (tables located per sheet, row and page; PDF paragraphs). An Excel title row is taken as the header (fixture: "Harbourview Clinic - Air Handling Unit Schedule" read as a column name). Header-row detection is missing. |
| Equipment schedule extraction | **D** | Granlund-specific parser (#10). There is no generic equipment interpreter (fixture: 0 devices from a PDF; the Excel and CSV schedules not interpreted). |
| Specification understanding | **D** | `specRequirements` is VTT-phrase-specific (#7). The AI pipeline extracts *relationships*, not requirements (`PI/server/knowledge/ai.mjs` relation types). |
| Requirement extraction | **D** | 0 of the 5 fixture requirements extracted. The knowledge "requirements" interpreter reads an ID / Requirement / Evidence table as text only (`interpret.mjs:126-134`). |
| Requirement execution | **D / E** | Hardcoded per VTT requirement number (#8). No rule engine. |
| Model quality validation | **D** | As above. The data for property-presence checks is present in the converted elements (section 4). |
| Geometry-based clash detection | **B** (engine) / **D** (product) | `detectClashes` accepts rules as data: the fixture's four custom tests ran without code changes and classified results (section 5). No UI or storage for the tests; runs only in the offline tool; the results reach the app only as imported issue records. |
| Organisation and responsibility extraction | **B / C** | Header-signature interpreters with synonyms read the fixture's staff list, org chart and escalation table. Its RASCI and exchange tables were not recognised (#18). |
| Contact resolution | **A** (given recognised documents) | `resolveRecord` / `peopleFor` (`PI/server/knowledge/service.mjs:290-…`): "Contact not established" rather than invention ("Supplier role" was flagged). |
| Information dependency extraction | **C** | Read from recognised interface tables only. The fixture's exchange table was not recognised; dependencies came from the register prerequisite links instead. |
| Knowledge graph | **A** | Per-project SQLite tables with evidence and decisions (`PI/server/store.mjs`); statuses and validation are generic. |
| Construction schedule import | **C** | Template-only headers (#15) and an ID pattern (#14). No P6 XER or MS Project XML. Works after reshaping (fixture). |
| Activity-to-model mapping | **C / D** | Manual mapping by storey, class or GUID works on any index (`PI/server/modelMapping.mjs:32-54`). Proposals are VTT-shaped (#6). |
| Construction readiness | **A** | Readiness engine and rules (`PI/src/model/readiness.js`, `rules.js`): fixture HC-1010 Blocked, HC-1020 Passes, with explanations. Depends only on the registers. |
| Recommended actions | **A** | Generated from the kind defaults and records (`rules.js:34-45`). Fixture: "Agree a delivery date for HC-MEP-SCH-0001 with Services." |
| Document version monitoring | **A** | Inventory version tips; knowledge version diffs with attribute changes (2.3.1). |
| Role-specific intelligence | **B** | `PI/src/model/perspectives.js` filters the same records; role names come from `roles.js` and the kind defaults. |
| Project isolation | **A** | Per-project stores and knowledge tables (fixture: separate projects; 2.3 test F). Not across ACC projects on one server (#4). |

## 4. Model validation: the 22 VTT requirements (deliverable 6)

**The VTT requirements are hardcoded:**
- extraction finds fixed VTT sentences (`documents.mjs:126-175`);
- execution switches on the requirement's number and the VTT model code (`checks.mjs:31-99`);
- property names such as `FI_Komponentti 01–05` are literal (`documents.mjs:168-169`; `checks.mjs:95`).

The engine does not "understand" a requirement, and a new requirement needs a new function. AI extraction does not
change that: it produces relationships, not executable rules. A rule would also have to be validated against the
model's actual property names.

**The five fixture requirements:**

| Requirement (fixture) | Extracted? | Executed? | Data available after conversion? | What it needs |
|---|---|---|---|---|
| Every fire-rated door must have a fire resistance rating | No | No | Yes: `Pset_DoorCommon.FireRating` (D-G02 lacks it) | A rule type for "property present"; **a definition of "fire-rated"** (here only ObjectType text: an assumption that needs confirmation) |
| Every electrical panel must have a unique asset identifier | No | No | Yes: `HC_AssetData.AssetID` (DB-F1 missing; EL-0001 duplicated) | A rule type for "present and unique within a set"; a definition of "electrical panel" (IfcElectricDistributionBoard) |
| All mechanical equipment must have manufacturer information | No | No | Yes: `Pset_ManufacturerTypeInformation.Manufacturer` (AHU-02 lacks it) | "Property present" plus an applicability set; "mechanical equipment" must be defined as IFC classes |
| All rooms must have a room number | No | No | Yes: `IfcSpace.Name` (1 space without one) | "Attribute present"; whether Name or LongName is the number is a project convention |
| All structural columns must have a material classification | No | No | **No:** materials are not extracted (#25) | Converter extension (IfcRelAssociatesMaterial / classification) plus a rule |
| Fire dampers accessible for inspection (R6) | No | No | Not a model property | **Manual or site verification** |

**What can be executed automatically today, generically:**
- **Nothing**, as a product feature.
- As **engine code** (the same logic, but hardcoded):
  - IFC schema version;
  - storey names and elevations against a list;
  - IfcMapConversion origin;
  - property present or not empty on a class set;
  - name in an allowed list;
  - geometric intersection and clearance.
- **Not supported:**
  - materials;
  - classification references;
  - type-level property sets for some cases (`checks.mjs:90`);
  - IfcSystem objects (`documents.mjs:171-172`);
  - units of property values;
  - relationships between elements (e.g. "every fire damper is in a fire-rated wall");
  - anything needing documents or the site.

**Needed:** a declarative rule model, made of an applicability filter (class, predefined type, property match,
storey) and an assertion:
- present;
- not empty;
- one of a list;
- matches a pattern;
- numeric range with unit;
- unique within scope;
- count;
- geometric relation.

The rules would be drafted from specifications (by AI or by hand) and confirmed by a person against the model's
property catalogue before they run. Requirements outside the model (R6) stay manual.

## 5. Equipment schedules and clash detection (deliverables 4 and 7)

**Schedules are VTT/Granlund-specific.**
- **PDF**: `parseDeviceSchedule` needs Granlund device lines (`301 TK 01 …`) and Finnish labels. It found **0**
  devices in the fixture's English PDF.
- **Excel and CSV**: the fixture's Excel schedule has three sheets with different layouts, title rows, and units
  inside headers ("Supply Air (l/s)", "Fan Motor (kW)", "Rated Power" with "1.1 kW" in the cell). It was parsed as
  tables, but:
  - **the title row became the header**;
  - no interpreter recognised the sheets.

  The panel CSV was parsed and not interpreted, and nothing was matched to IFC tags.
- **Required versus optional**: there is no generic model. The VTT reconciliation marked electrical input power as
  missing only because the Granlund labels say `Liitäntäteho`. Its relevance per equipment type came from the
  engineering analysis (`reconcile.mjs:202-205`), not from configuration.
- **The fixture's fire damper** has no electrical supply by design ("Fusible link (no power)"). Nothing in the
  engine would flag it, but nothing would know it is exempt either.

  Required fields must be configured per equipment type, for example:
  - AHU: airflow, motor power, supply;
  - pump: duty, head, rated power;
  - fire damper: rating; **power not applicable**.

  Values should be parsed with units (l/s ↔ m³/h, kW, V/ph/Hz).

**Clash engine: configurable, but not exposed.** The fixture's four tests were passed to `detectClashes` as data
(`clashes.mjs:53` takes `rules`):

| Test | Result |
|---|---|
| HVAC ducts vs structural beams | Duct × B1: **structural intersection**, opening status "not verifiable" |
| Pipes vs structural columns | LTHW pipe × C1: **structural intersection**, opening status "not verifiable" |
| Cable trays vs ducts | **verified intersection** (geometric) |
| Sprinkler pipes vs other services | **verified intersection** |

- **Kept distinct**:
  - candidate (bounding box);
  - geometric intersection;
  - clearance;
  - provided opening (when openings have geometry);
  - possible support contact;
  - unreviewed.

  "Verified engineering clash" exists only after human review, as an issue record.
- **Not generic yet**:
  - the default rules (VTT codes);
  - the support-contact exception (a Finnish name);
  - there is no UI or project storage for tests;
  - there is no in-app run (only `tools/pi-vtt-extract.mjs`);
  - there is no "intentional connection" detection (e.g. a duct ending at an AHU) beyond the support-rail name rule;
  - permitted penetrations depend on modelled opening geometry, which the VTT extraction lacks.
- **Selecting elements**: tests select elements by IFC class within a model code. Selecting by system (e.g. sprinkler
  vs heating pipes, which are both IfcPipeSegment) needs a property filter. The fixture's sprinkler test selected the heating pipe too, because both are IfcPipeSegment; only the geometry kept it out of the results.

## 6. Onboarding a new ACC project today (deliverable 5)

| Step | Today | UI / developer |
|---|---|---|
| 1. Connect ACC | APS sign-in or the app token | Server configuration (APS app, `APS_AUTH_MODE`). Developer or operator. |
| 2. Select an authorised project | Discover hubs and projects, then confirm (`accSetup.js`) | **UI.** But one project per server (replaces the previous one). |
| 3. Discover files | Sync the inventory | **UI** |
| 4. Classify documents and models | Document rules: UI (2.3.1). Model selection: **none**, only the four VTT names | **Developer** (#1) |
| 5. Process IFC models | Prepare / convert | **Developer** for any non-VTT file |
| 6. Extract project requirements | Not available | **Developer** (new extractor per specification style) |
| 7. Configure supported validation checks | Not available | **Developer** (new check functions) |
| 8. Extract organisation and responsibilities | Knowledge sync (tables), AI for prose | **UI**, if the tables use known headers; otherwise **developer** (synonyms) |
| 9. Extract information dependencies | Same; recognised interface tables only | **UI / developer** |
| 10. Import schedules | Register import (template headers, ID pattern) | **UI after manual reshaping**; P6/MSP native formats are **not supported** |
| 11. Review suggested mappings and relationships | Validation Queue; model mapping (manual works, proposals VTT-shaped) | **UI** |
| 12. Generate project-specific intelligence | Readiness, actions, roles | **UI.** Works once registers exist. |

**Partial data behaves correctly.** A project with no registers and no documents shows 0 activities and no people
(fixture). Nothing is invented. A models-only project could not be tested end to end, because its models cannot be
converted (#1). The viewer, the federation and a property-presence check would apply once they can.

## 7. Non-VTT fixture: test results (deliverable 7)

**Fixture.** *Harbourview Clinic* (fictional), generated by `tools/pi-agnostic-fixture.mjs` into
`PI/scenario/agnostic-harbourview/`:
- **Models**: 3 IFC4 models, ARC/STR/MEP, with:
  - floors "Ground Floor"/"First Floor"/"Roof" and "00 Ground"/"01 First";
  - English property sets;
  - a material on the columns;
  - doors, spaces, boards, AHUs, a pump and a fire damper.
- **Documents**: an English specification with R1–R6 (PDF and TXT); an Excel schedule (3 sheets, title rows); a panel
  CSV; a PDF schedule.
- **Governance tables**: RASCI, a staff list, an exchange table, escalation and an org chart.
- **Registers**: a P6 export; the template shape with A1010 IDs; reshaped registers.

**Run.** `node tools/pi-agnosticism-audit.mjs`. It calls the existing engine unchanged. Raw results are in
`docs/agnosticism-audit-results.json`.

**42 checks: 19 work, 5 partly work, 14 fail, 2 not supported, 2 crash.**

| Area | Result |
|---|---|
| Inventory | Kind and CDE state correct. Discipline found for "Architecture" only ("Structure" and "Building Services" folders not recognised). **No IFC is selectable for conversion** (VTT names only). |
| IFC conversion | ✔ All three models, with property sets. ✘ Material on C1 not extracted. ⚠ The 4 IfcSpace elements came out without geometry (a fixture-encoding or converter behaviour, not investigated further), which made the federation "extent" check fail. |
| Storeys | ✔ Read from all models. ✘ VTT storey correspondence **crashed** (needs ARK). ✘ No floor alias for "Ground Floor" / "00 Ground". |
| Federation | ✔ Ran with ARC/STR/MEP. |
| Requirements | ✘ 0 of 6 extracted, 0 executed. ✘ The data-quality observations **crashed**. The data for R1–R4 is present (computed by hand: D-G02, DB-F1 and duplicate EL-0001, AHU-02, 1 unnamed space). |
| Schedules | ✘ PDF: 0 devices. ⚠ Excel: parsed, title row taken as the header, not interpreted. ✘ Panel CSV not interpreted. |
| Clashes | ✘ Default rules skipped. ✔ The four custom tests found the expected intersections, with the categories kept. |
| Model mapping | ✘ "No model scope rule for Mechanical"; "The HVAC model is not converted". |
| Registers | ✘ P6 export: 6 required columns missing. ✘ Template shape: `A1010` rejected by the ID format. ✔ After reshaping, all three registers imported. |
| Readiness | ✔ HC-1010 Blocked (equipment schedule only Submitted), HC-1020 Passes. Explanation and action are correct. |
| Knowledge | ✔ Staff list (via "Position", "Full Name", "Email"), org chart, escalation table. ✘ RASCI and exchange table not recognised. ✘ No responsibility for `HC-MEP-SCH-0001`. ✔ "Contact not established" for the generic "Supplier role". |
| Partial data, isolation | ✔ An empty project shows no readiness and no people. ✔ Separate stores. |

This fixture is an initial technical test with tiny synthetic models. It is not a substitute for an independent
real BIM dataset (section 9).

## 8. Architecture: generic versus dataset-specific (deliverable 4)

```
Generic platform (A/B)                 VTT adapter (D) - dataset-specific
───────────────────────────────────    ────────────────────────────────────────────
ACC client, inventory walk             config.PRIMARY_MODELS / DATASET
per-project SQLite store               server/vtt/documents  (Granlund, VTT spec phrases)
register schema + import (template)    server/vtt/checks     (requirement-number dispatch)
readiness engine + rules + roles       server/vtt/model      (ARK reference, schedule ↔ IFC match)
knowledge: parse / interpret / graph   server/vtt/clashes    (rules on VTT codes; engine generic)
validation queue, audit, versions      server/vtt/reconcile  (dataset builder: fixture)
IFC converter, model index, federation tools/pi-vtt-extract  (the only place checks/clashes run)
viewer (colour/levels keyed to codes)  scenario/vtt/*.json   (precomputed results the app shows)
```

**What is generic:**
- the data model and its workflows;
- the knowledge graph and readiness, including recommended actions;
- isolation.

**What is VTT-specific:**
- model selection;
- requirement understanding and execution;
- schedule understanding;
- clash configuration;
- the in-app engineering evidence.

**Where Phase 2.2's results live.** The engineering findings were produced offline and imported as register rows,
with precomputed evidence JSON. Phase 2.2's results are therefore **data for one dataset**, not a capability that
reruns on a new project.

## 9. Prioritised remediation plan with effort (deliverables 8 and 10)

Effort is in engineer-days for one experienced developer, including tests. Uncertainty is about ±30%.

| P | Change | Removes | Effort |
|---|---|---|---|
| **P0** | **Per-project model registry.** List every IFC in the inventory; a person selects models and assigns code, discipline and reference model; convert any of them. Remove `PRIMARY_MODELS` and `DATASET` from runtime. | #1, #2, #5 (partly) | 4–6 |
| **P0** | **Per-project ACC link.** A mapping and inventory per Project Intelligence project. | #4 | 4–6 |
| **P0** | **Discipline and model-code configuration** for the viewer, levels, readiness and mapping proposals (reference model, colours, discipline→classes defaults editable per project). | #5, #6, #12 | 3–4 |
| **P0** | **Schedule import mapping.** A column-mapping step with saved profiles; a configurable ID pattern; header-row detection for Excel. | #14, #15, Excel title rows | 4–6 (P6 XER / MSP XML: +5–8) |
| **P1** | **Generic model-rule engine.** The declarative applicability + assertion model (section 4), a property catalogue per model, results with GUIDs, an in-app run in a worker. Port the VTT checks to rules. | #8, #9 | 10–14 |
| **P1** | **Converter extension.** Materials, classification references, type property sets, units. | #25 | 3–5 |
| **P1** | **Requirement → rule drafting.** AI or manual drafts from specifications, validated against the property catalogue, confirmed by a person; unsupported requirements are marked manual. Keep `specRequirements` as a VTT adapter. | #7 | 6–9 |
| **P1** | **Clash tests as project configuration.** UI and storage, filters by class and property or system, an in-app run, no VTT names in the defaults. | #11 | 5–8 |
| **P1** | **Equipment-schedule interpreter.** Header signatures with synonyms, units, tag matching to IFC, required fields per equipment type (configurable, with "not applicable"). | #10 | 7–10 |
| **P2** | **Knowledge vocabulary as configuration.** RASCI, synonym sets, a record-ID pattern and prefix→kind per project; floor aliases proposed from the model storeys against document text, for any naming. | #16, #17, #18 | 4–6 |
| **P2** | **Alignment.** Manual alignment / calibration for models in different frames; CRS support via a projection library. | #23 | 5–10 |
| **P2** | **Separate the VTT adapter.** Move it into `adapters/vtt/`; replace the `VTT_SOURCE` provenance with a dataset label; remove the `fixture === 'vtt'` branches (make the evidence drawers generic). | #13, #20, #21, #26 | 3–4 |
| **P2** | **Per-user ACC permission enforcement**, and the signed-in capability audit. | Permissions | 5–10 |

**Totals:**
- **P0: ~15–22 days.** After this, a new project becomes an onboarding exercise for models, documents, schedules
  and readiness.
- **P1: ~31–46 days.** For configurable validation, schedules and clashes.
- **P2: ~17–30 days.**
- **Overall: ~63–98 engineer-days.**

The estimates exclude a real-project pilot and the UX work for the onboarding wizard (add about 5–8 days).

## 10. What an independent real-project test needs (deliverable 9)

From a project unrelated to VTT or Riverside, ideally from a different authoring tool and country:
1. **Discipline IFC models**, current versions: at least architecture, structure, mechanical and electrical, plus
   plumbing or fire protection if available. At least one model should be in IFC2X3, and one should be exported from
   a different tool, such as Revit, ArchiCAD or Tekla.
2. **Earlier versions** of at least one model, to test version monitoring.
3. **The BIM Execution Plan and EIR / BIM requirements** (PDF or DOCX), with explicit property requirements.
4. **A model QA report or checklist**, if the project has one, to compare against computed results.
5. **Equipment schedules** for mechanical, electrical and plumbing, in their native layout (Excel and PDF).
6. **The construction programme** as a native export (P6 XER or XML, or MS Project XML), plus the same as Excel.
7. **The MIDP / TIDP or deliverables register**, and a document register with status codes.
8. **The responsibility matrix**, the organisation / contact list (anonymised) and the escalation procedure.
9. **A coordination issue or clash report** (BCF or Navisworks / Solibri export), to compare with computed clashes.
10. **An RFI and technical query register** and a **procurement or long-lead schedule**.
11. **Permission to read the ACC project** with a named user, so the user-level capability audit can run.

## 11. Limitations of this audit

- **Fixture scale.** The fixture is synthetic and tiny (a few elements per model). It shows what the code accepts,
  not how it scales or behaves on real geometry.
- **Space geometry.** The IfcSpace elements in the fixture came out without geometry. I did not establish whether
  the cause is the fixture encoding or converter behaviour.
- **Live AI.** AI prose extraction was not run on the fixture, so there was no model call and no cost. It would
  extract relationships, not executable requirements.
- **Scope.** The audit covers the Project Intelligence code and the shared ACC / IFC modules it uses. Other apps in
  the repository were not audited.
