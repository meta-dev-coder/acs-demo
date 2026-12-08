# SuperDNA Project Intelligence (`?demo=project-intelligence`)

Managed BIM coordination and VDC reporting. Business question: *is the construction work planned for the coming
weeks (the construction look-ahead; six weeks by default, configurable per project) ready to begin? If not, what blocks
it, who owns the next action, and what evidence proves progress?*

Requirements: `SuperDNA_Project_Intelligence_Updated.xlsx` (seven roles, pain points, buying-demo priorities,
shared demo and evidence) and `SuperDNA_Project_Intelligence_Buying_Demo.pdf`.

**Status: Phases 1 and 2 built.** Phase 2 adds the shared data model, register import, the readiness engine, ACC
reconciliation, model-to-activity mapping, the four-tab Project Intelligence workspace and the redesigned Overview.
Phases 3–5 (role dashboards, BCF/CL-042 closure workflow, weekly report, Ask Project Intelligence) are not built.

## Scenario versus data

*Riverside Commercial Building* is a fictional scenario. The geometry is the VTT NordicLCA Office Concrete
BuildingPermit IFC dataset, read from the ACC project **Project Intelligence POC**. Every record carries a provenance
(`src/model/provenance.js`): `LIVE_ACC`, `VTT_SOURCE`, `IMPORTED_EVIDENCE`, `USER_CONFIRMED`, `SYNTHETIC_DEMO`,
`UNKNOWN`. Missing evidence is `UNKNOWN`, never passed. The latest ACC version is never shown as the authorised
revision (no accessible review record, see the capability audit).

## Layout

| Path | Role |
|---|---|
| `server/api.mjs` | `/api/project-intelligence/*`: status, ACC discovery and mapping, sync, inventory, versions, file streaming, capability audit, models, federation |
| `server/inventory.mjs` | Recursive "Project Files" walk; CDE state, discipline, kind, dataset-variant check, primary-model location |
| `server/pacing.mjs` | One ACC request at a time; ACC's `403 API request capacity exceeded` is backed off and retried, then reported as `RATE_LIMITED` |
| `server/capabilities.mjs` | Read-only probes of ACC APIs (reviews, transmittals, issues, model coordination, submittals, admin) |
| `server/convertWorker.mjs` | Shared IFC converter (`shared/server/ifc/convert.mjs`, web-ifc) in a worker thread |
| `server/modelIndex.mjs` | Per-model index (storeys from `IfcBuildingStorey.Elevation`, element → storey, MEP class counts, anchors) and the federation checks |
| `server/glbParts.mjs`, `partsWorker.mjs` | Splits a GLB over 400 MB into display parts by IFC class, keeping every feature id |
| `src/piDemo.js` | Page shell: navy collapsible sidebar, project switcher, seven-role selector, ACC status, disclosure |
| `src/views/` | `overview.js`, `models.js` (federated model + documents), `planned.js` |
| `src/viewer/federatedViewer.js` | Cesium viewer: one shared frame, visibility, isolate, storey filter, discipline colours, selection, properties, zoom, section, reset |
| `tests/`, `e2e/` | `node --test` unit/integration tests; Playwright spec with the API mocked |

State lives in `.data/project-intelligence/` (git-ignored): `acc-mapping.json`, `inventory.json`, `sync-status.json`,
`capabilities.json`, and `models/<key>/` (source IFC, GLB, gzip, elements, index, diagnostics, parts). A model is
converted once per ACC version and converter version.

## Reused, adapted, added

- **Reused as is:** the Seagirt Autodesk sign-in (`projects/seagirt/server/aps/api.mjs`). The composition roots
  (`vite.config.js`, `shared/server/index.mjs`) pass the *same* `aps` instance to Seagirt and PI, so one Autodesk
  session serves both. Tokens stay server-side.
- **Moved to `shared/` (PROJECTS.md rule: used by two projects):** `aps/oauth.mjs`, `aps/dataManagement.mjs`,
  `ifc/convert.mjs`, `ifc/glb.mjs`, `ifc/georef.mjs`. One-line re-export stubs at the old Seagirt paths keep every
  Seagirt import unchanged.
- **Changed in shared code (output-identical):** the converter now indexes `IfcRelDefinesByProperties` once instead of
  web-ifc's per-element inverse search. That search made the HVAC model (283,817 relationships) take hours. Verified
  byte-identical GLB and elements on ELE and STRUC; `shared/tests/ifcConvertPsets.test.mjs` compares against web-ifc's
  own `getPropertySets`; Seagirt's 409 unit tests pass.
- **Not reused:** Seagirt's IFC screen (`ifcSpatialScreen.js`) is tied to its electrical twin and globe placement.
  The PI viewer is a separate, smaller module. Seagirt's version comparison (`compare.mjs`) is the starting point for Phase 4.

## ACC findings (verified 4 Dec 2026, app access)

- Hub *SuperDNATechnolab* (US); project *Project Intelligence POC*. "Project Files" → *Project Intelligence POC* →
  `00`–`07` folders (`05 - Project Controls`, `06 - BIM Coordination`, `07 - Weekly Reports` exist besides the CDE
  states). 42 folders and 51 files: the 18 baseline files plus 33 placeholder `README.txt` notes. All V1 except the HVAC BIM spec (V2).
- The four primary IFCs are in `01 - Work in Progress/<discipline>`: ARK 82.3 MB, STRUC 3.2 MB, ELE 3.7 MB, HVAC 344.5 MB.
- Capabilities, probed with the app token: Docs ✔; Reviews ✘ forbidden; Transmittals ✘ 400 (user context);
  Issues ✘ refuses app tokens (needs a signed-in user); Model Coordination ✘ forbidden (matches the subscription);
  Submittals ✘ forbidden; Admin users ✘ scope. No public read API is used for Build Schedule; MIDP and procurement are
  not ACC objects. **Authorised revisions, approvals and acknowledgements cannot be read yet**; re-run the audit
  after a user sign-in (Overview → *Run capability audit*).
- ACC rate limit: bursts are refused with **403 "API request capacity exceeded"**. A full sync waits out several of them (≈65 s).

## Models and alignment

| Model | Schema | Elements with geometry | Triangles | GLB (gzip) | Convert |
|---|---|---|---|---|---|
| ARK | IFC4, mm | 12,477 / 13,784 | 2.85 M | 230 MB (53 MB) | 136 s |
| STRUC | IFC4, mm | 1,635 / 3,617 | 0.25 M | 14 MB | 5 s |
| ELE | IFC4, mm | 3,478 / 3,487 | 0.68 M | 65 MB | 3 s |
| HVAC | IFC4, mm | 47,525 / 47,535 | 13.9 M | 1.17 GB → ventilation part 288 MB (63 MB) + piping/valves/insulation 884 MB (183 MB), on demand | 139 s |

Federation result: **aligned**, no translation needed (largest coordinate 86.5 m):
- VTT's alignment cube (1×2×3 m at the IFC origin) coincides exactly in ARK, ELE and HVAC.
- 179 STRUC columns lie within 1 mm (median) of ARK columns, although STRUC's `IfcSite` has no rotation and
  ARK/ELE/HVAC state 40.33°. Each file carries that rotation in a different place, and the geometry agrees.
- 15 storeys agree with ARK within 0.05 m, matched by elevation where names differ (`02_Kerros` = `Level_02`, +59.70 m).
- Only ARK has an `IfcMapConversion` (EPSG:3879). Nothing is placed geographically: the viewer shows local building
  coordinates with the globe off.
- STRUC assigns every element to one storey "Unknown" at elevation 0, so STRUC hides under a storey filter (the page says so).
- Coordination content exists: ELE has 1,185 `IfcCableCarrierSegment` + 616 fittings; HVAC has 4,253
  `IfcDuctSegment` + 3,087 fittings. No clash has been identified or mapped to CL-042.

## Commands

```bash
npm run dev                                   # then /?demo=project-intelligence (Autodesk sign-in from the Overview)
node tools/pi-acc-check.mjs --map --sync      # app access: map the suggested project and read the inventory
node tools/pi-acc-check.mjs --models          # download + convert the four IFCs (cached), print the federation checks
node tools/pi-acc-check.mjs --capabilities    # probe ACC API access
node --test projects/project-intelligence/tests/*.test.mjs shared/tests/ifcConvertPsets.test.mjs
npx playwright test projects/project-intelligence/e2e
```

## Known limitations (Phase 1)

- Not on the EC2 live-dc host yet (`shared/server/liveDc/` does not mount this API; worker files need bundling).
- Conversion runs in the dev-server process (in worker threads). HVAC needs ~4.5 GB RAM and ~4 min the first time.
- First browser load downloads ~150 MB gzipped (ARK + ELE + STRUC + HVAC ventilation). The piping part adds 183 MB
  and pushed the tab to 2.4 GB of JS heap on an M1. Tiling, quantisation or meshopt compression would be needed before EC2.
- The section tool is one horizontal plane. Picking thin MEP elements needs zooming in.
- The mapping is stored per server, not per user; the role selector is a perspective, not an access control.

## Phase 2: shared intelligence

### Data model (`src/model/schema.js`, store `server/store.mjs` → `.data/project-intelligence/pi.sqlite`)

Nine registers, one record kind each, stable IDs, explicit references validated on import:

| Register (sample file) | Kind | References |
|---|---|---|
| 01 Construction Schedule | `activity` | `predecessors` → activity |
| 02 MIDP | `deliverable` | `dependsOn` → designInput |
| 03 Document Review Register | `review` | `deliverableId` → deliverable |
| 04 Coordination Issue Register | `issue` | element GUIDs, source revisions, verification evidence (Phase 4 schema) |
| 05 Procurement Register | `procurement` | — |
| 06 Design Input Register | `designInput` | `dependsOn` → designInput |
| 07 Model Audit Register | `auditFinding` | model + revision |
| 08 Modelling Task Register | `modellingTask` | `waitingFor` → IDs |
| 09 Activity-to-Deliverable Mapping | `prerequisite` | activity → (review · deliverable · issue · procurement · designInput · auditFinding · modellingTask · activity), gate, required-by |

Every record stores its provenance, register file, row and import time. Re-importing upserts by ID: nothing is
duplicated, unchanged rows are not rewritten. Confirmed MIDP ↔ ACC file and activity ↔ IFC element mappings are in the
`mappings` table with who confirmed them and when.

Templates: `registers/templates/*.xlsx`. Riverside samples: `registers/samples/*.xlsx` and `registers/samples/csv/*.csv`
(regenerate with `node tools/pi-registers.mjs`; content in `scenario/riverside.mjs`). Nothing is uploaded to ACC.

### Readiness rules (`src/model/rules.js`, engine `src/model/readiness.js`)

- Prerequisite result PASSED only on positive evidence: review Approved / Approved with comments; MIDP acceptance
  Accepted; procurement Delivered with a date; design input Approved; audit finding Cleared in a revision; modelling
  task Validated; issue Verified closed **with** agreed correction, revised model, rerun result, verifier, date and
  evidence status Verified. A missing record or status is UNKNOWN.
- Outstanding + Mandatory gate → **blocker** unless a committed recovery date (promised decision / promised recovery /
  forecast delivery / target resolution / correction date) lands ≥ 1 day before the required-by date (default: the
  activity's planned start) and is not already past → then **risk**. Advisory gate (e.g. predecessor activities) → risk.
- Activity: BLOCKED (any blocker) · INSUFFICIENT_EVIDENCE (any unknown, or no configured checks) · AT_RISK · PASSES.
- Upstream chains (`dependsOn`) are reported behind a direct prerequisite and never counted. Downstream exposure walks
  explicit predecessor links; no delay in days is computed.
- Look-ahead: activities starting in [assessment date, +42 days).

Baseline (12 Dec 2026): 24 activities, 16 pass, 5 at risk, 3 blocked; ACT-105 blocked by RV-021 (P03), RV-022 (P02),
DEL-025, CL-042, CL-043, CL-044, PO-101. With the Phase 4 test fixture (CL-042 verified with full evidence): 6 blockers,
still blocked, ACT-110 still exposed.

### ACC reconciliation (`src/model/reconcile.js`)

States: expected · submitted · under review · returned · authorised for intended use · superseded · authorisation
unknown. Authorisation only from a review approval or a recorded MIDP acceptance; never from a file existing, its
folder or its latest version. File mappings are suggested (exact expected name; discipline model for model
deliverables) and confirmed by a person. Placeholder README notes are excluded from engineering counts and mappings.

### Model mapping (`server/modelMapping.mjs`)

Scenario "Level 2" is matched to ARK storey `Level_02` by name and to ELE/HVAC `02_Kerros` by equal elevation
(+59.70 m); the basis is shown with every proposal. Proposals are never highlighted; a confirmed mapping stores the
resolved GlobalIds and model version. Unknown storeys, classes or GUIDs are rejected. No rule exists for plumbing,
fire protection or finishes (no FP model; no reliable class rule), so those say "Model mapping required".

### API

`/api/project-intelligence/intel/*` (see `server/intelligence.mjs`). Phase 3 perspectives: `/intel/perspectives/<role>`.

### Tests

`node --test projects/project-intelligence/tests/*.test.mjs` (64 incl. shared); `npx playwright test
projects/project-intelligence/e2e/projectIntelligence.spec.ts` (mocked with the real engine's output);
`PI_E2E_BASE=http://localhost:5199 npx playwright test projects/project-intelligence/e2e/workspace.live.spec.ts`
(live ACC + models; needs `APS_AUTH_MODE=app npx vite --port 5199`).

## Phase 2.1: UI/UX refinement

One design system for every screen (`src/pi.css`: tokens, primitives and components; `src/views/views.css`: screen
layouts only) and reusable components for the Phase 3 role dashboards:

| Component | File | Used by |
|---|---|---|
| KPI cards, readiness KPIs, distribution bar, weekly timeline, Gantt cell | `src/ui/components.js` | Overview, Look-ahead, Delivery |
| Priority action list (`prioritise`, `priorityList`) | `src/ui/components.js` | Overview |
| Dependency chain, status / classification / source indicators | `src/ui/components.js` | Investigation, drawers |
| Drawer (`createDrawer`) and evidence body (`evidenceBody`) | `src/ui/components.js` | every screen |
| Empty, loading and error states | `src/ui/components.js` | every screen |
| BIM viewer panel (tool rail, levels, X-ray, section, fullscreen, selection, highlight banner) | `src/ui/viewerPanel.js` | Overview, Investigation, Models |
| One shared viewer per page (models downloaded and built once) | `src/viewer/sharedViewer.js` | the viewer panel |

Navigation: Overview · Project Intelligence (Look-ahead, Investigation) · BIM Coordination · Information Delivery (the
single MIDP view) · Models & Documents · Weekly Reports · Administration › Data & Mapping (Connections, Register
imports, Deliverable mapping, Model mapping, Data quality) and Settings. No development labels; unavailable areas say so.

Viewer presentation (never changes source geometry): neutral backdrop; architecture and structure in IFC materials,
electrical yellow and HVAC blue ("services by discipline"); optional X-ray; the first view frames the visible models in
the building's own plan axes (principal axis of element centres, `index.fitFrame`), three-quarter view; a project may
save an Overview view (Riverside's demo view: cut just above Level 2). VTT's alignment cube is hidden with spaces and openings by default.

Screenshots (before at 1440×900; after at 1440×900 and 1920×1080): `docs/phase2.1-screenshots/`.

## Phase 2.1: configurable platform

Riverside is one dataset on the platform, not the platform. Product code holds no project values; projects, rule sets
and assessment defaults are data.

**Projects** (`server/store.mjs`). Every record, import, mapping, setting and rule version is scoped to a project
(`forProject(id)` is the only access). The browser sends `x-pi-project`; `?project=` opens one, Settings › Project
switches. A project uses ACC files and BIM models only while it is *linked* to the mapped ACC project
(`accLink` in `server/intelligence.mjs`): change the ACC mapping and a linked project stops using them and says why.
A store from before projects existed is migrated once into its own project.

**Datasets** (`scenario/fixtures.mjs`): `riverside` (demo; the original configuration, the saved Level 2 view, the
disclosure, linked to the ACC project at load) and `northgate` (`scenario/northgate.mjs`: an isolated test project with
different IDs, dates, disciplines, levels, zones, activity types and relationships; not linked to ACC). Each loads into
its own project through the normal register pipeline: Settings › Project › Datasets, or `POST /intel/fixtures/ID/load`.

**Assessment context** (`src/model/assessment.js`, toolbar `src/ui/assessmentContext.js`). As-of date: a scenario date,
or *Live*: today in the project's time zone. Window: next 7 days, 2 / 4 / 6 / 8 / 12 weeks, or custom dates. Filters:
discipline, level, zone, owner and status. The server resolves the context against the project's defaults and
recalculates everything: population, KPIs, blockers, risks, exposure and delivery progress. Filters narrow the population
only; an activity keeps every prerequisite, and cross-disciplinary ones are flagged and counted. One context is shared by
Overview, Look-ahead, Investigation and Delivery (discipline only), and remembered per project in the browser.

**Readiness configuration** (`src/model/rules.js`, Settings › Readiness configuration). Per prerequisite kind: gate
policy (as mapped / always mandatory / advisory), the disciplines and activity types it applies to, passing evidence
states, and the responsible role and team. Also the recovery buffer, the unknown-evidence policy (insufficient evidence,
or a blocker on mandatory gates) and the verification evidence a closed issue needs. Every save is a new version with
who, when and why (Settings › Version history).

The rule set cannot be used to weaken requirements:
- Contractual, engineering and safety requirements cannot be made advisory. The engine keeps them Mandatory even when a
  link's own category is protected; the server refuses such a rule set.
- Evidence can be tightened but not loosened past what counts as positive evidence. "Unknown" is never a passing state.
- The minimum verification fields cannot be removed.

Changing configuration needs rights: `PI_ADMIN_KEY` on the server (entered in Settings, kept for the browser session),
or a request from the server itself in local development. Roles stay perspectives, not rights.

**Model mapping** (Data & Mapping › Model mapping). A proposal opens *Review & confirm*, which shows:
- the model and version;
- the IFC storey with its elevation;
- the element types with counts, and the total;
- the basis for the proposal.

Nothing is saved or highlighted until it is confirmed. "View on model" (Investigation, Models `?highlight=`) uses
confirmed elements only.

**Tests**: `tests/platform.test.mjs` covers:
- the Riverside regression;
- the periods and custom ranges, and live mode in the project's time zone;
- filters with cross-disciplinary dependencies;
- configuration effects, protected limits and rights;
- unknown-evidence policy;
- persistence across restart, project isolation and ACC re-mapping, and legacy migration.

The browser tests in `e2e/projectIntelligence.spec.ts` (toolbar, filters, configuration, mapping review, project switching) are answered by the real engine. The live suite adds a server-side period change.

Screenshots: `docs/phase2.1-screenshots/configurable/`.

## Phase 2.2: VTT data reconciliation

Principle: simulate the construction project and its workflows, not the building's engineering facts.

**Pipeline** (developer tools; read-only towards ACC and the VTT files):

1. `node --max-old-space-size=12000 tools/pi-vtt-extract.mjs [--fetch http://localhost:5199]` reads the ACC inventory, the four converted IFC models (original `source.ifc` untouched) and the supporting documents (downloaded through the app's ACC content route). It writes `.data/project-intelligence/vtt/engineering.json`, which contains:
   - the sources;
   - storey correspondence;
   - the component inventory;
   - device schedules and IFC matches;
   - BIM requirements, model checks and coordination findings.
2. `node --max-old-space-size=8000 tools/pi-vtt-reconcile.mjs` builds the reconciled dataset and validates every row like an import. It writes:
   - `scenario/vtt/reconciled.json` (the nine registers, verified ACC file mappings, the per-record report and a summary);
   - `scenario/vtt/evidence.json` (the bounded evidence the app shows);
   - `registers/vtt-reconciled/`.
3. `node --max-old-space-size=8000 tools/pi-vtt-export.mjs --zip <path>` writes the registers, the engineering inventory, the reports and a README, and zips them as `Project_Intelligence_VTT_Reconciled_Registers.zip`.

**Modules** (`server/vtt/`):

| Module | What it does |
|---|---|
| `documents.mjs` | PDF text per page; parses the Granlund device and component lists. Rating kinds are kept apart and blank values stay blank. Extracts BIM-specification requirements, each tied to the text on the page it cites. |
| `model.mjs` | Storey correspondence by elevation, validated by element heights. Component inventory. Schedule ↔ IFC matching: only a device code matches; anything else needs confirmation. |
| `checks.mjs` | Checks against the specification requirements. Data-quality observations are labelled as not VTT requirements. |
| `geometry.mjs`, `clashes.mjs` | Exact triangle intersection on the converted geometry. Covers trays vs ducts, trays vs pipes, electrical vs beams and ducts vs structure. Separates verified intersections, clearance cases, structural intersections (opening not verifiable) and possible support contacts. Picks a small demonstration set. |
| `reconcile.mjs` | The reconciled registers. Engineering facts are looked up, and workflow fields are marked as simulated field by field. |

**In the application:**

- **Datasets.** The reconciled dataset is its own project, `riverside-vtt`, loaded by the `vtt` fixture. Riverside is unchanged.
- **Provenance per record.** "Record provenance" sets the store provenance of each row. "Field provenance" says where each value comes from.
- **Data & Mapping › Reconciliation** shows:
  - a dataset switch;
  - summary figures;
  - the sources inspected;
  - the model checks;
  - the coordination results;
  - the per-record report with evidence;
  - the outstanding confirmations.
- **Evidence drawers** (Investigation, Delivery, Reconciliation) show:
  - field provenance;
  - document page text;
  - IFC element properties;
  - the ACC file and version;
  - the check or geometric result;
  - a stale-version warning.
- **View on model.** `?section=models&show=issue:CL-042` or `show=auditFinding:AF-108` highlights the actual elements and frames a clash closely.
- **Capability audit.** Results are classified by availability. A refusal is not taken to mean that ACC lacks the capability.

**Tests:** `tests/reconciliation.test.mjs` (12) and one live browser test. When the local model cache is present, two of them check against the actual models: every GlobalId exists in its model version, and the checks reproduce the snapshot exactly.

Screenshots: `docs/phase2.2-screenshots/`.

## Phase 2.3: Project Knowledge

Project Knowledge reads the governance documents in the linked ACC project and builds project-scoped, evidence-backed relationships:
- responsibilities;
- contacts;
- information providers and receivers;
- escalation rules;
- dependencies.

Every relationship keeps its ACC item and version, document, location, excerpt, method and time.

Tables (contact directory, RACI, interface matrix, communication matrix, reporting lines, RFI register, requirements, MIDP and TIDPs) are recognised by their columns and read deterministically. Prose is read by Claude only when AI extraction is on. Its output is schema-checked and excerpt-validated, and stays a suggestion until a person confirms it.

| Workspace | What it shows |
|---|---|
| Project Knowledge › Documents | Governance documents from ACC, their extraction status and counts; sync and reprocess |
| Organisation & Responsibilities | Reporting lines, the responsibility matrix, a role's profile, the contact directory, escalation rules |
| Information Dependencies | A focused upstream / downstream graph with evidence per edge |
| Validation Queue | Version changes, conflicts, unverified engineering dependencies, AI suggestions, outdated references, missing or ambiguous contacts, audit trail |
| Activity Investigation | Each blocker's root cause, provider and contact, who is waiting, the responsible role, affected deliverables and activities, escalation, and a draft information request (never sent) |

Only confirmed dependencies reach the readiness engine. Architecture: `docs/phase2.3-architecture.md`. AI evaluation: `docs/phase2.3-ai-extraction-evaluation.md`. Screenshots: `docs/phase2.3-screenshots/`.

### Phase 2.3.1: stabilisation

Phase 2.3.1 adds:
- the prepared AI review with batch confirmation;
- location aliases;
- classification rules, including PDFs and historical registers;
- version attribute changes;
- group membership and reporting lines by scope;
- contact redaction and restricted documents;
- the editable information-request draft;
- a document-change test project (`vtt-kg-test`).

The corrected governance documents are produced by `node tools/pi-knowledge-corrections.mjs`. Results:
`docs/phase2.3.1-report.md`. Screenshots: `docs/phase2.3.1-screenshots/`.

## Phase 2.4: generic project onboarding and multi-project ACC

Each project now has its own:
- ACC connection (hub, project and folders);
- inventory and file classification;
- model registry (any IFC files, any codes and disciplines);
- converted-model cache;
- schedule and register import templates, with column mapping.

Onboarding runs from **Administration › Project setup**.

The VTT knowledge lives only in `server/adapters/vtt.mjs`, `server/vtt/*` and the offline tools. A **MOCK ACC** test integration (`PI_MOCK_ACC=on`, or the tests) serves the non-VTT Harbourview Clinic fixture.

- Report: `docs/phase2.4-report.md`
- Real-project guide: `docs/onboarding-guide.md`
- Screenshots: `docs/phase2.4-screenshots/`

## Phase 2.5.1: Requirement Intelligence and generic model validation

The **Requirement Intelligence** section has four tabs: Requirements, Rule Library, Validation Results and Run History.

- **Requirements:** extracted from the project's own specification documents (PDF, DOCX, XLSX, CSV, TXT), with source evidence. Mandatory requirements are kept apart from recommendations, examples, definitions and guidance. Conflicts are preserved.
- **Rules:** a declarative, versioned schema (`pi-rule/1`, `server/requirements/rules.mjs`) with allowlisted operators and a server-side validator, so no code is ever executed. Rules are created by hand in the visual editor, or drafted by AI and checked by the server. Only an authorised user can approve a rule, and only approved rules give official results. Approval is refused while questions are open, a mapping is unconfirmed, or the requirement is in an unresolved conflict.
- **Metadata:** types, materials, classifications, quantities and units are read separately from the cached IFC (`server/requirements/metadata.mjs`, `metadata.json`), so geometry is never reconverted.
- **Engine:** element-level results (pass, fail, insufficient evidence, not applicable, error). Runs are cached and become stale when a model or specification version changes. Results of approved rules are published as Model Audit findings.

Code: `server/requirements/*`, `src/views/requirements.js`.

Tools:
- `tools/pi-requirements-fixture.mjs` and `tools/pi-requirements-fixture-v2.mjs` generate the fictional test data.
- `tools/pi-vtt-migration-assessment.mjs` runs the read-only VTT assessment and the 68k-element performance measurement.

MOCK ACC test versions (`POST /acc/mock/versions`) are limited to an allow-list.

- Report: `docs/phase2.5.1-report.md`
- Evidence: `docs/phase2.5.1-evidence/`
- Screenshots: `docs/phase2.5.1-screenshots/`

## Phase 2.5.2: Equipment Schedule Intelligence

Open it from **Models & Documents › Equipment**. It has four tabs: Equipment Register, Information Gaps, Schedule vs Model, and Mapping & Sources. The pipeline is:

- **Extraction:** schedules are read generically (`server/equipment/extract.mjs`).
  - Formats: Excel (several sheets and tables, merged and multi-row headers, unit rows), CSV, DOCX tables and text PDFs (column positions, repeated headers).
  - Record-oriented documents use a declarative layout profile instead (`records` or `lines`). It is configuration, validated by the rule engine's safe-pattern check.
- **Column mapping:** columns map to an extensible property catalogue (`catalogue.mjs`).
  - Proposals come from deterministic rules (`mapping.mjs`) and, optionally, the AI (`ai.mjs`), which sees headers and samples only.
  - Every mapping is approved by an authorised user, and approved mappings can be saved as templates.
- **Values and validation:**
  - Values are normalised deterministically (`units.mjs`, the shared unit table).
  - Validation uses the same rule engine, through the `equipment` target. Records of linked schedules are validated together, and conflicting values are never resolved automatically.
- **Matching and comparison:** schedule ↔ IFC matching and the property comparison (`match.mjs`) work only on confirmed matches and approved comparisons.
- **Tools:**
  - `tools/pi-equipment-fixture.mjs` generates the fictional test data.
  - `tools/pi-vtt-equipment-comparison.mjs` runs the read-only Granlund comparison.

Report: `docs/phase2.5.2-report.md` · Evidence: `docs/phase2.5.2-evidence/` · Screenshots: `docs/phase2.5.2-screenshots/`

## Phase 3: role-based workspaces (My Workspace)

**My Workspace** is the first navigation entry. The landing page stays the Overview. The role selector in the top bar chooses the perspective. For the Design Engineer and BIM Modeller there is also a discipline; for every role, the project roles it "acts as" can be narrowed.

- **Projection:** `server/workspace/projection.mjs` turns the project's existing records into work items with stable ids (`WI-<kind>-<id>`). The inputs are the readiness assessment (not recomputed), the knowledge graph (responsibility, exchanges, validation state), the equipment gaps and the validation queue. Priority is an ordered list of reasons, not a score: blocks an upcoming activity > overdue > puts an activity at risk > due in the period > other.
- **Perspectives:** `annotate()` selects and annotates the same items for each role (relevance, mine / waiting, actions). `waitingViews()` uses only documented exchanges and direct dependants. `roleKpis()` returns 5 counts per role, each listing the items behind it.
- **API:**
  - `GET /intel/workspace?role=&discipline=&acting=` plus the assessment parameters;
  - `GET /intel/workspace/items/:id`.
  Both are read-only. Contacts and edit rights come from the server's configuration check, never from the role.
- **UI:** `src/views/workspace.js`. It reuses the assessment toolbar, `dependencyChain`, `segmented`, the viewer panel (loaded only on the Model context tab) and the draft editor. `openDraftEditor` now takes a draft type, and `GET /intel/knowledge/draft` takes `type`. Actions open the existing screens with the entity selected.
- **Project mapping:** the setting `workspace.personas` (JSON: role id → project role names) overrides the default role-name patterns.

Report: `docs/phase3-report.md` · Evidence: `docs/phase3-evidence/` · Screenshots: `docs/phase3-screenshots/` (`tools/pi-phase3-screenshots.mjs`)

### Role-based navigation

The sidebar follows the selected role: primary menus first, then the supporting ones under a collapsible **More** group. Administration appears only with server-reported configuration rights, and **Personal settings** are for everyone. My Workspace is the landing screen. Shared screens open on the role's tab and show a focus strip (the role lens). The navigation is presentation only: the administration APIs refuse requests without configuration rights, whatever role is selected. Details: `docs/phase3-navigation.md` · Screenshots: `docs/phase3-navigation-screenshots/`.

## Phase 3.1: role-based workspaces and navigation refinement

**Navigation:** one configuration of navigation entries, `src/model/navigation.js`. Each entry has a route, label, icon, screen, default tab/register/filters and permission. Role-specific labels open shared screens: Construction Readiness, Document Register, Equipment Intelligence, Design Deliverables. Phase 5 report entries are configured but never shown.

**Header:** active project and selector, Demo/Test data chip, ACC chip (reachable now vs data last read), role, profile.

**Workspaces:**
- My Workspace has a layout per role. Coordinator and modeller views integrate the model.
- Nine work registers (Issues & Risks, BIM Coordination, Issue Resolution, Model Quality, Information Exchanges, Design Inputs, Submissions & Reviews, My Modelling Tasks, Model Corrections) are the same view in register mode.
- The selected item answers problem / why / who / when / next, with one primary action.

**Status consistency:** coordination geometry and review state are kept apart (`coordinationState`); every item has one display status (`displayOf`); records later reconciled are shown as superseded or unverified (`currencyOf`, fixture `reconciledBy`).

**Role mapping:** Data & Mapping › Role mapping (`GET`/`PUT /intel/workspace/personas`, the PUT needs configuration rights). Role preview in Personal settings hides Administration without changing permissions.

Report: `docs/phase3.1-report.md` · Evidence: `docs/phase3.1-evidence/` · Screenshots: `docs/phase3.1-screenshots/` (`tools/pi-phase3.1-screenshots.mjs`)

### Navigation simplification (end of Phase 3.1)

**Sidebar:** 2–5 items per role. Supporting functions live in consolidated parent workspaces (`HUBS` in `src/model/navigation.js`, rendered by `src/views/hub.js`): one tab bar over the existing screens and registers, plus contextual links and record actions. Old deep links open the right parent workspace and tab.

**Header:** Administration is in a settings menu (configuration rights only), Personal settings and Role preview in the profile menu. Space is reserved for Ask the Twin (Phase 5).

Details and the old → new mapping: `docs/phase3.1-navigation-simplification.md` · Screenshots: `docs/phase3.1-navigation-screenshots/`
