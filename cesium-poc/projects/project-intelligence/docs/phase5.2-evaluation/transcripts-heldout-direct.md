# Transcripts — heldout-direct

Each turn: the question, the answer as the panel shows it (headline, summary, items / table rows, truncated), the lookups (tool, input, time) and the deterministic checks with their result.

## HO-01 · riverside-vtt · project-manager

### HO-01 — Anything stopping work from going ahead in the coming fortnight?

**Verdict: correct** · 55 ms · mode direct

> **2 activities blocked (2026-12-12 – 2026-12-25)**  
> Readiness assessment as of 2026-12-12: 13 activities in the window; 8 ready, 3 at risk, 2 blocked, 0 with insufficient evidence.
> - ACT-125 · Basement main switchboard and distribution boards — starts 2026-12-15 · 2 blocking, 1 at risk · Electrical package manager · next: Confirm expedited delivery or a recovery plan for PO-106 with Procurement lead.
> - ACT-105 · Level_02 electrical installation (distribution boards and lighting) — starts 2026-12-16 · 6 blocking, 3 at risk · Electrical package manager · next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.
> KPIs: Activities 13 · Ready 8 · At risk 3 · Blocked 2
> Sources: readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12)
> Actions: navigate: Open the look-ahead; navigate: Open ACT-125 · Basement main switchboard and distribution boards; navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…

Lookups: get_readiness({"status":"BLOCKED","limit":15}) 0 ms

Checks: ✓ should: uses get_readiness; ✓ must: mentions /ACT-1\d\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-02 · riverside-vtt · project-manager

### HO-02 — Give me the activities on the second floor that are in trouble

**Verdict: correct** · 51 ms · mode direct

> **1 activity blocked on Level 2 (2026-12-12 – 2027-01-22)**  
> Readiness assessment as of 2026-12-12: 25 activities in the window; 13 ready, 6 at risk, 4 blocked, 2 with insufficient evidence.
> - ACT-105 · Level_02 electrical installation (distribution boards and lighting) — starts 2026-12-16 · 6 blocking, 3 at risk · Electrical package manager · next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.
> KPIs: Activities 25 · Ready 13 · At risk 6 · Blocked 4
> Sources: readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12)
> Actions: navigate: Open the look-ahead; navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…

Lookups: get_readiness({"status":"BLOCKED","limit":15,"storey":"Level 2"}) 0 ms

Checks: ✓ should: uses get_readiness; ✓ must: mentions /ACT-105/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-03 · riverside-vtt · bim-coordinator

### HO-03 — Count the ducts in the HVAC model

**Verdict: correct** · 62 ms · mode direct

> **4253 elements of IfcDuctSegment**  
> Counted in HVAC V1 from the model index, which lists elements WITH geometry only (models[].elements - models[].withGeometry elements have no shape and are not in these counts). 0 in confirmed activity mappings.
>
> | Group | Elements | With geometry | Mapped |
> |---|---|---|---|
> | IfcDuctSegment | 4253 | 4253 | 0 |
> Sources: HVAC model (ACC V1)
> Actions: navigate: Open Models

Lookups: query_model({"ifc_class":"IfcDuctSegment","model":"hvac","group_by":"class"}) 0 ms

Checks: ✓ should: uses query_model; ✓ must: mentions /IfcDuctSegment/; ✓ must: mentions /\b\d{3,}\b/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-04 · riverside-vtt · bim-coordinator

### HO-04 — Break down the electrical model by storey

**Verdict: correct** · 47 ms · mode direct

> **3478 elements by storey**  
> Counted in ELE V1 from the model index, which lists elements WITH geometry only (models[].elements - models[].withGeometry elements have no shape and are not in these counts). 0 in confirmed activity mappings.
>
> | Group | Elements | With geometry | Mapped |
> |---|---|---|---|
> | 02_Kerros | 705 | 705 | 0 |
> | 03_Kerros | 692 | 692 | 0 |
> | 04_Kerros | 692 | 692 | 0 |
> | 00_Kellari | 565 | 565 | 0 |
> | 01_Kerros | 530 | 530 | 0 |
> | 05_Kerros | 293 | 293 | 0 |
> | Merenpinta | 1 | 1 | 0 |
> Sources: ELE model (ACC V1)
> Actions: navigate: Open Models

Lookups: query_model({"model":"electrical","group_by":"storey"}) 0 ms

Checks: ✓ should: uses query_model; ✓ must: mentions /02_Kerros/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-05 · harbourview-clinic-requirements · bim-manager

### HO-05 — Did the structural columns pass the classification check?

**Verdict: correct** · 71 ms · mode direct

> **6 approved rules: 8 failing elements**  
> 9 rules in total; only approved rules' authoritative runs are results (6 with results). Draft rules have no result.
>
> | Rule | Title | State | Applicable | Passed | Failed | Insufficient |
> |---|---|---|---|---|---|---|
> | RL-001 | Fire-rated doors shall be rated FD30 | draft (not approved: no authoritative result) | — | — | — | — |
> | RL-002 | Structural columns must be classified using Uniclass 2015 | current result | 4 | 2 | 2 | 0 |
> | RL-003 | Electrical panels must have a unique asset identifier in the format E… | current result | 4 | 4 | 0 | 0 |
> | RL-004 | Fire-rated doors must have Pset_DoorCommon.FireRating recorded | current result | 4 | 1 | 2 | 1 |
> | RL-005 | Fire-rated doors on escape routes shall be rated FD60 | draft (not approved: no authoritative result) | — | — | — | — |
> | RL-006 | All rooms must have a room number | current result | 4 | 2 | 2 | 0 |
> | RL-007 | Mechanical equipment (air handling units and pumps) must have manufac… | current result | 4 | 2 | 2 | 0 |
> | RL-008 | Air handling unit motor power at least 1 kW and stated with unit | current result | 3 | 3 | 0 | 0 |
> | RL-009 | Spaces shall state their occupancy | draft (not approved: no authoritative result) | — | — | — | — |
> KPIs: Approved rules 6 · Failing elements 8 · Insufficient evidence 1 · Stale results 0
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs
> Actions: navigate: Open Validation Results

Lookups: get_validation_results({"view":"summary"}) 0 ms

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /fail/i; ✓ must: mentions /RL-002|Uniclass/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-06 · harbourview-clinic-requirements · bim-manager

### HO-06 — Which checks have not been approved yet?

**Verdict: correct** · 78 ms · mode direct

> **6 approved rules: 8 failing elements**  
> 9 rules in total; only approved rules' authoritative runs are results (6 with results). Draft rules have no result.
>
> | Rule | Title | State | Applicable | Passed | Failed | Insufficient |
> |---|---|---|---|---|---|---|
> | RL-001 | Fire-rated doors shall be rated FD30 | draft (not approved: no authoritative result) | — | — | — | — |
> | RL-002 | Structural columns must be classified using Uniclass 2015 | current result | 4 | 2 | 2 | 0 |
> | RL-003 | Electrical panels must have a unique asset identifier in the format E… | current result | 4 | 4 | 0 | 0 |
> | RL-004 | Fire-rated doors must have Pset_DoorCommon.FireRating recorded | current result | 4 | 1 | 2 | 1 |
> | RL-005 | Fire-rated doors on escape routes shall be rated FD60 | draft (not approved: no authoritative result) | — | — | — | — |
> | RL-006 | All rooms must have a room number | current result | 4 | 2 | 2 | 0 |
> | RL-007 | Mechanical equipment (air handling units and pumps) must have manufac… | current result | 4 | 2 | 2 | 0 |
> | RL-008 | Air handling unit motor power at least 1 kW and stated with unit | current result | 3 | 3 | 0 | 0 |
> | RL-009 | Spaces shall state their occupancy | draft (not approved: no authoritative result) | — | — | — | — |
> KPIs: Approved rules 6 · Failing elements 8 · Insufficient evidence 1 · Stale results 0
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs
> Actions: navigate: Open Validation Results

Lookups: get_validation_results({"view":"summary"}) 0 ms

Checks: ✓ should: uses get_validation_results or get_requirements; ✓ must: mentions /draft/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-07 · harbourview-clinic-requirements · bim-modeller

### HO-07 — List the requirements that apply to doors

**Verdict: correct** · 55 ms · mode direct

> **1 requirement**  
> 14 current requirements from 2 documents; 6 with an approved rule, 3 with a draft rule only, 5 with no rule. None is reviewed unless stated.
> - RQ-86ff573a09 · FS-02: Fire-rated doors shall be rated FD60 on escape routes. — mandatory · HC-Fire-Strategy-Requirements.xlsx · Requirements › worksheet "Requirements", row 3 · capability: requires additional model data · rules: RL-005 v1 draft · review: unreviewed
> Sources: HC-Fire-Strategy-Requirements.xlsx (worksheet "Requirements", row 3)
> Actions: navigate: Open Requirements

Lookups: get_requirements({"text":"apply doors"}) 0 ms

Checks: ✓ should: uses get_requirements; ✓ must: mentions /door/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-08 · harbourview-clinic-requirements · information-manager

### HO-08 — How many requirement statements were extracted and from which documents?

**Verdict: correct** · 70 ms · mode direct

> **14 requirements**  
> 14 current requirements from 2 documents; 6 with an approved rule, 3 with a draft rule only, 5 with no rule. None is reviewed unless stated. Showing the first 12 of 14; ask "show more" for the rest.
> - RQ-2fbfe5161a · FS-01: Every fire-rated door shall be rated FD30. — mandatory · HC-Fire-Strategy-Requirements.xlsx · Requirements › worksheet "Requirements", row 2 · capability: after applicability clarification · rules: RL-001 v1 draft · review: unreviewed
> - RQ-37c2ca8362 · Fire dampers shall be accessible for inspection. — mandatory · HC-BIM-Requirements.docx · 3 Other requirements › 3 Other requirements › paragraph 1 · capability: manual review · no rule · review: unreviewed
> - RQ-4040dc1e3b · Motor power of air handling units shall be at least 1 kW and stated with its unit. — mandatory · HC-BIM-Requirements.docx · 2 Model information requirements › 2 Model information requirements › paragraph 7 · capability: after applicability clarification · rules: RL-008 v1 approved · review: unreviewed
> - RQ-4102ec0ffb · All structural columns must have a material classification using Uniclass 2015. — mandatory · HC-BIM-Requirements.docx · 2 Model information requirements › 2 Model information requirements › paragraph 5 · capability: automatic · rules: RL-002 v1 approved · review: unreviewed
> - RQ-460883e5da · Every electrical panel must have a unique asset identifier in the format EL-NNNN. — mandatory · HC-BIM-Requirements.docx · 2 Model information requirements › 2 Model information requirements › paragraph 2 · capability: after property mapping · rules: RL-003 v1 superseded, RL-003 v2 approved · review: unreviewed
> - RQ-4a90e63019 · For example, a fire door may be labelled FD30. — example · HC-BIM-Requirements.docx · 2 Model information requirements › 2 Model information requirements › paragraph 1 · capability: not a requirement · no rule · review: unreviewed
> - RQ-5445f28bfa · Door leaf widths should be at least 900 mm where practicable. — recommendation · HC-BIM-Requirements.docx · 2 Model information requirements › 2 Model information requirements › paragraph 6 · capability: not a requirement · no rule · review: unreviewed
> - RQ-5a06c10329 · Every fire-rated door must have a fire resistance rating recorded in Pset_DoorCommon.FireRating. — mandatory · HC-BIM-Requirements.docx · 2 Model information requirements › 2 Model information requirements › paragraph 1 · capability: automatic · rules: RL-004 v1 approved · review: unreviewed
> - RQ-5ff229a91f · HC-R-10: Spaces shall state their occupancy — mandatory · HC-BIM-Requirements.docx · 4 Requirement table › 4 Requirement table › table 1, row 2 · capability: automatic · rules: RL-009 v1 draft · review: unreviewed
> - RQ-86ff573a09 · FS-02: Fire-rated doors shall be rated FD60 on escape routes. — mandatory · HC-Fire-Strategy-Requirements.xlsx · Requirements › worksheet "Requirements", row 3 · capability: requires additional model data · rules: RL-005 v1 draft · review: unreviewed
> - RQ-a4c978c467 · All rooms must have a room number. — mandatory · HC-BIM-Requirements.docx · 2 Model information requirements › 2 Model information requirements › paragraph 4 · capability: after property mapping · rules: RL-006 v1 approved · review: unreviewed
> - RQ-ec00422d3c · Fire-rated door means a doorset with a tested fire resistance period, identified in the model by the project property HC_DoorData.FireDoor = TRUE. — definition · HC-BIM-Requirements.docx · 1 Definitions › 1 Definitions › paragraph 1 · capability: not a requirement · no rule · review: unreviewed
> Sources: HC-Fire-Strategy-Requirements.xlsx (worksheet "Requirements", row 2); HC-BIM-Requirements.docx (3 Other requirements › paragraph 1); HC-BIM-Requirements.docx (2 Model information requirements › paragraph 7); HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5); HC-BIM-Requirements.docx (2 Model information requirements › paragraph 2); HC-BIM-Requirements.docx (2 Model information requirements › paragraph 1); HC-BIM-Requirements.docx (2 Model information requirements › paragraph 6); HC-BIM-Requirements.docx (2 Model information requirements › paragraph 1)
> Actions: navigate: Open Requirements; navigate: Open Requirements

Lookups: get_requirements({"text":"how many statements extracted"}) 0 ms → get_requirements({}) 0 ms

Checks: ✓ should: uses get_requirements; ✓ must: mentions /\b14\b/; ✓ must: mentions /HC-BIM-Requirements/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-09 · harbourview-clinic-equipment · design-engineer

### HO-09 — Add up the electrical load of all equipment

**Verdict: correct** · 126 ms · mode direct

> **Total electrical input power: 13.6 kW (7 of 10 items)**  
> 7 of 10 item(s) counted; 3 without a stated value and 0 with conflicting values are NOT in the total. Deterministic sum in code; items stated in several schedules count once when the values agree; conflicting values are excluded, never chosen.
> - AHU-03: not counted — empty in HC-Electrical-Load-Schedule.csv; empty in HC-Plant-Equipment-Schedule.pdf
> - FCU-01: not counted — no schedule has this column for it
> - FCU-03: not counted — no schedule has this column for it
> - AHU-01: 6.4 kW — 6.4 kW · HC-Electrical-Load-Schedule.csv row 2; 6.4 kW · HC-Plant-Equipment-Schedule.pdf page 1, line 3
> - AHU-02: 4 kW — 4.0 kW · HC-Electrical-Load-Schedule.csv row 3; 4.0 kW · HC-Plant-Equipment-Schedule.pdf page 1, line 4
> - EF-01: 0.55 kW — 0.55 kW · HC-Electrical-Load-Schedule.csv row 7; 0.55 kW · HC-Mechanical-Equipment-Schedule.xlsx sheet "Fans and FCUs", row 3
> - EF-02: 0.25 kW — 0.25 kW · HC-Mechanical-Equipment-Schedule.xlsx sheet "Fans and FCUs", row 4
> - FCU 02: 0.2 kW — 0.2 kW · HC-Electrical-Load-Schedule.csv row 8
> - P-01: 1.3 kW — 1.3 kW · HC-Electrical-Load-Schedule.csv row 5; 1.3 kW · HC-Plant-Equipment-Schedule.pdf page 1, line 8
> - P-02: 0.9 kW — 0.9 kW · HC-Electrical-Load-Schedule.csv row 6
> KPIs: Total 13.6 kW · Counted 7 · Missing 3 · Conflicting 0
> Sources: HC-Electrical-Load-Schedule.csv; HC-Mechanical-Equipment-Schedule.xlsx; HC-Plant-Equipment-Schedule.pdf
> Actions: navigate: Open Equipment

Lookups: get_equipment({"view":"sum","property":"electrical_input_power"}) 0 ms

Checks: ✓ should: uses get_equipment; ✓ must: mentions /13\.6/; ✓ must: mentions /7 of 10/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-10 · harbourview-clinic-equipment · design-engineer

### HO-10 — Do the schedules agree on the airflow of AHU-02?

**Verdict: correct** · 293 ms · mode direct

> **AHU-02 · Air handling unit**  
> In 3 schedule rows. IFC match: confirmed (decision recorded) (MEP Air handling unit 2). Next: Resolve 2 conflicting value(s) with the authors (source precedence not established: neither source is assumed right).
> - Location: Roof
> - Cross-document link: confirmed
> - Conflicts: Airflow
> - Gaps: none
> - Schedule vs model: Electrical input power: match; Manufacturer: match; Model number: match; Motor output power: missing_model; Airflow: equivalent; External static pressure: match; Electrical input power: match; Airflow: conflict
>
> | Schedule | Location | Values |
> |---|---|---|
> | HC-Electrical-Load-Schedule.csv v1 | row 3 | Supply voltage: 400 V; Phases: 3; Current: 7 A; Electrical input power: 4 kW |
> | HC-Mechanical-Equipment-Schedule.xlsx v2 | sheet "Air Handling Units", row 7 | Location: Roof; Airflow: 1600 l/s; External static pressure: 400 Pa; Motor output power: 4 kW; Manufacturer: Northwind Air; Model number: NW-AHU-20; Weight: em… |
> | HC-Plant-Equipment-Schedule.pdf v1 | page 1, line 4 | Airflow: 7200 m3/h; Electrical input power: 4 kW; Supply voltage: 400 V |
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; HC-Electrical-Load-Schedule.csv (row 3); HC-Mechanical-Equipment-Schedule.xlsx (sheet "Air Handling Units", row 7); HC-Plant-Equipment-Schedule.pdf (page 1, line 4)
> Actions: navigate: Open AHU-02 in Equipment; select_element: Select Air handling unit 2 in the model

Lookups: search_project({"query":"AHU-02","limit":3}) 0 ms → get_equipment({"view":"profile","identifier":"AHU-02"}) 0 ms

Checks: ✓ should: uses get_equipment; ✓ must: mentions /1600/; ✓ must: mentions /7200/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-11 · harbourview-clinic-equipment · bim-manager

### HO-11 — Which equipment has not been matched to a model element?

**Verdict: correct** · 120 ms · mode direct

> **10 equipment items in 3 schedules**  
> IFC match: 7 confirmed, 2 unmatched, 1 ambiguous.
>
> | Equipment | Category | Schedules | IFC match | Complete | Gaps |
> |---|---|---|---|---|---|
> | AHU-01 | Air handling unit | 3 | confirmed | 100% | 0 |
> | AHU-02 | Air handling unit | 3 | confirmed | 94% | 0 |
> | AHU-03 | Air handling unit | 3 | confirmed | 88% | 1 |
> | EF-01 | Fan | 2 | confirmed | 100% | 0 |
> | EF-02 | Fan | 1 | unmatched | 100% | 0 |
> | FCU 02 | Fan coil unit | 1 | confirmed | 100% | 0 |
> | FCU-01 | Fan coil unit | 1 | ambiguous | 100% | 0 |
> | FCU-03 | Fan coil unit | 1 | unmatched | 100% | 0 |
> | P-01 | Pump | 3 | confirmed | 100% | 0 |
> | P-02 | Pump | 3 | confirmed | 88% | 0 |
> Sources: HC-Electrical-Load-Schedule.csv; HC-Mechanical-Equipment-Schedule.xlsx; HC-Plant-Equipment-Schedule.pdf
> Actions: navigate: Open Equipment

Lookups: get_equipment({"view":"register"}) 0 ms

Checks: ✓ should: uses get_equipment; ✓ must: mentions /unmatched|ambiguous|proposed/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-12 · harbourview-clinic-equipment · information-manager

### HO-12 — Which version of the mechanical schedule did we process?

**Verdict: correct** · 79 ms · mode direct

> **0 model(s) behind ACC, 0 document(s) with a newer version not read**  
> Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.
> - HC-Mechanical-Equipment-Schedule.xlsx V2: changes from the previous version — added EF-02, FCU-03 · removed FCU-01 (row 2 with this identifier), FCU-02 · AHU-02 airflow: 2000 l/s → 1600 l/s
>
> | Item | Processed | Latest in ACC | State / changes |
> |---|---|---|---|
> | HC-Equipment-Information-Requirements.docx (requirements) | V1 | V1 | current |
> | HC-Electrical-Load-Schedule.csv (equipment) | V1 | V1 | current |
> | HC-Mechanical-Equipment-Schedule.xlsx (equipment) | V2 | V2 | added : EF-02 , FCU-03 , removed : FCU-01 (row 2 with this identifier) , FCU-02 , changed : AHU-02 airflow: 2000 l/s → … |
> | HC-Plant-Equipment-Schedule.pdf (equipment) | V1 | V1 | current |
> | HC-Equipment-Information-Requirements.docx (knowledge) | V1 | V1 | current |
> | HC-Equipment-Responsibility.csv (knowledge) | V1 | V1 | current |
> | HC-MIDP.csv (knowledge) | V1 | V1 | current |
> | HC-Team-Directory.csv (knowledge) | V1 | V1 | current |
> Sources: ACC inventory versions, processed document versions, rule runs, finding model revisions; ACC inventory versions, processed document versions, rule runs, finding model revisions
> Actions: navigate: Open Models; navigate: Open Models

Lookups: get_versions({"scope":"documents","name":"mechanical schedule process"}) 0 ms → get_versions({"scope":"documents"}) 0 ms

Checks: ✓ should: uses get_versions or get_equipment or get_document; ✓ must: mentions /V2|version 2/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-13 · riverside-vtt · document-controller

### HO-13 — Which MIDP items are still under review?

**Verdict: correct** · 51 ms · mode direct

> **6 deliverables (awaiting review)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> - DEL-021 · DEL-021 · Level_02 electrical layout — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-12 · review P03: Pending approval · Electrical design lead · needed by ACT-105
> - DEL-022 · DEL-022 · Level_02 single-line diagram — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-12 · review P02: Pending approval · Electrical design lead · needed by ACT-105
> - DEL-025 · DEL-025 · Electrical IFC model (whole building), accepted for installation — Submitted · progress: at risk · due 2026-12-08 · site need 2026-12-15 · no review · Electrical BIM lead · needed by ACT-125, ACT-105, ACT-118
> - DEL-026 · DEL-026 · HVAC IFC model (whole building), accepted for installation — Submitted · progress: on track · due 2026-12-08 · site need 2026-12-17 · no review · HVAC BIM lead · needed by ACT-106, ACT-115
> - DEL-027 · DEL-027 · Level_02 HVAC layout — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-17 · review P03: Pending approval · Mechanical design lead · needed by ACT-106
> - DEL-032 · DEL-032 · Level_03 electrical layout — Under review · progress: at risk · due 2026-12-18 · site need 2027-01-04 · review P02: Pending approval · Electrical design lead · needed by ACT-113
> Sources: 02_MIDP.csv (row 7); 02_MIDP.csv (row 8); 02_MIDP.csv (row 23); 02_MIDP.csv (row 24); 02_MIDP.csv (row 10); 02_MIDP.csv (row 13)
> Actions: navigate: Open the MIDP; navigate: Open DEL-021 · Level_02 electrical layout

Lookups: get_information_delivery({"status":"awaiting_review"}) 0 ms

Checks: ✓ should: uses get_information_delivery; ✓ must: mentions /review/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-14 · riverside-vtt · document-controller

### HO-14 — Has DEL-028 been accepted?

**Verdict: correct** · 65 ms · mode direct

> **DEL-028 · Authorised for intended use**  
> Level_02 reflected ceiling plan. submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> - Progress: complete
> - Due: 2026-12-04
> - Site need: 2026-12-20
> - Current review: no review recorded
> - ACC file: not mapped
> - Needed by: ACT-110
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; 02_MIDP.csv (row 11)
> Actions: navigate: Open DEL-028 · Level_02 reflected ceiling plan; navigate: Open the MIDP; navigate: Open DEL-028 · Level_02 reflected ceiling plan

Lookups: search_project({"query":"DEL-028","limit":3}) 0 ms → get_information_delivery({"deliverable_id":"DEL-028"}) 0 ms

Checks: ✓ should: uses get_information_delivery or get_record_evidence; ✓ must: mentions /DEL-028/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-15 · riverside-vtt · information-manager

### HO-15 — Where do the documents talk about building permits?

**Verdict: correct** · 51 ms · mode direct

> **10 passages partly match “building permits”**  
> No passage contains every word of "building permits"; these contain the most of them (building). Treat them as partial matches. Showing the first 8 of 10; ask "show more" for the rest.
> - Riverside_Project_Governance_P01.docx V1 · Exchange information requirements › table 1, row 3 — ID: EIR-02; Requirement: Identify applicable building storey and discipline; Evidence: Confirmed IFC mapping
> - BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf V1 · page 1, lines 1–12 — BIM SPECIFICATION 1 ( 2 ) · 202 4 - 06 - 14 · BIM Specification · ARK_NordicLCA_ Office _ C oncrete_BuildingPer mit .ifc · D ISCIPLINE A RCH · Illustration image · Object · Intended use · Design phase building permit · Revision date · Organisation Arkkitehtitoimisto Huvila · BIM contact person
> - BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf V1 · page 1, lines 25–34 — Classification systems used Talo2000 · Layer systems used Talo2000 · Naming of building elements http://uri.suomi.fi/codelist/rakrek/raktkk_builtsystem_1_0 · Unit system Metric · Coordinate system ETRS - GK 25 planar coordinates · N2000 e levation system · Orig in location (x,y,z) X = E = I Y = N = P Z · Orig in 25505…
> - BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf V1 · page 2, lines 1–12 — BIM SPECIFICATION 2 ( 2 ) · 202 4 - 06 - 14 · Level names and elevation s in the Sea level +0,0 0 0 · N2000 system Basement + 51,700 · Level_01 + 55,500 · Level_02 + 59,700 · Level_03 + 63,650 · Level_04 + 67,600 · Level_05 +71,920 · Roof + 77,890 · IFC version IFC4 (IFC 4.0.2.1) · Level of detail (LoD) building permit
> - BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf V1 · page 2, lines 13–24 — Deviations from the LoD · Level of information (LoI) building permit · Deviations from the LoI · Presentation of the phasing - · Building element and component coding Source of information · http://uri.suomi.fi/codelist/rakrek/raktkk_builtsystem_1_0 Element attribute/ Name · Propertyset Property Used values · Pset_Wal…
> - BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf V1 · page 2, lines 25–36 — Pset_ColumnCommon · Pset_DoorCommon · Pset_WindowCommon · Pset_RoofCommon · Pset_StairCommon · Pset_CeilingCommon · Pset________Common IsLoadBearing · Load - bearing elements TRUE · Identification of load - bearing · Non - load - bearing elements FALSE or empty · building elements · Pset ________Common WallCovering Su…
> - BIM_Specification_STRUC_NordicLCA_Office_Concrete_BuildingPermit.pdf V1 · page 1, lines 1–12 — BIM SPECIFICATION 1 ( 3 ) · 202 4 - 0 9 - 06 · BIM Specification · STRUC _NordicLCA_ Office _ C oncrete _BuildingPermit .ifc · D ISCIPLINE Structural · Illustration image · Object · Intended use · Design phase building permit · Revision date · Organisation Gravicon Oy · BIM contact person
> - BIM_Specification_STRUC_NordicLCA_Office_Concrete_BuildingPermit.pdf V1 · page 2, lines 1–12 — BIM SPECIFICATION 2 ( 3 ) · 202 4 - 0 9 - 06 · GENERAL MODELLING PRINCIPLES · Classification and naming of building Class Name Prefix · elements · 1 DELTA_BEAM B · 4 PIPE_COLUMN C · 6 PRIM_BEAM B · 11 HOR_BRACE VB · 11 VER_BRACE VB · 100 PETRA EB_PETRA · 201 RECTANGLE_COLUMN P
> Sources: Riverside_Project_Governance_P01.docx (Exchange information requirements › table 1, row 3); BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf (page 1, lines 1–12); BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf (page 1, lines 25–34); BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf (page 2, lines 1–12); BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf (page 2, lines 13–24); BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf (page 2, lines 25–36); BIM_Specification_STRUC_NordicLCA_Office_Concrete_BuildingPermit.pdf (page 1, lines 1–12); BIM_Specification_STRUC_NordicLCA_Office_Concrete_BuildingPermit.pdf (page 2, lines 1–12)
> Actions: open_document: Open Riverside_Project_Governance_P01.docx in ACC; open_document: Open BIM_Specification_ARK_NordicLCA_Office_… in ACC

Lookups: search_documents({"view":"search","query":"building permits"}) 0 ms

Checks: ✓ should: uses search_documents; ✓ must: mentions /BuildingPermit|building permit/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-16 · riverside-vtt · information-manager

### HO-16 — Who do I escalate a material delay to?

**Verdict: correct** · 54 ms · mode direct

> **6 communication / escalation procedures**  
> As documented in the project's communication rules.
>
> | Trigger | When | First contact | Escalation |
> |---|---|---|---|
> | Construction activity blocked | Mandatory prerequisite outstanding | Responsible package manager | Construction manager; Project manager |
> | Coordination issue | Mandatory gate threatened | BIM coordinator (SuperDNA) | BIM manager |
> | Material delay | Forecast later than site need | Procurement lead | Project manager |
> | Missing deliverable | Contractual date missed | Responsible owner; if blank, Information manager for routing | Information manager |
> | Missing design input | Overdue or no recovery commitment | Provider role in interface matrix | Design manager |
> | Pending technical approval | Release date threatened | Reviewer role in review register | Design manager |
> Sources: project knowledge graph (governance documents, registers)

Lookups: get_governance({"topic":"procedures"}) 0 ms

Checks: ✓ must: mentions /Project manager|Procurement lead/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-17 · riverside-vtt · project-manager

### HO-17 — What would be affected if DEL-025 slips?

**Verdict: correct** · 61 ms · mode direct

> **DEL-025: 3 upstream, 4 downstream (depth 3)**  
> Electrical IFC model (whole building), accepted for installation (Submitted). Downstream records may be affected; no delay is calculated. Unconfirmed (AI-suggested) edges are not confirmed dependencies and do not change readiness.
> - DI-003 · needs DI-003 (Equipment selection) — depth 1 · knowledge · documented
> - DI-002 · needs DI-002 (Load calculation) — depth 2 · knowledge · documented
> - DI-001 · needs DI-001 (Confirmed equipment ratings) — depth 3 · knowledge · documented
> - ACT-105 · needed by ACT-105 (Accepted model) — depth 1 · knowledge · documented
> - ACT-105 · needed by ACT-105 (Mandatory: Electrical IFC model accepted for installation) — depth 1 · register · register
> - ACT-118 · needed by ACT-118 (Mandatory) — depth 1 · register · register
> - ACT-125 · needed by ACT-125 (Mandatory) — depth 1 · register · register
> - ACT-110 · needed by ACT-110 (Predecessor exposure) — depth 2 · knowledge · documented
> - ACT-110 · needed by ACT-110 (Advisory) — depth 2 · register · register
> Sources: project registers (dependsOn, predecessors, prerequisite links), knowledge graph relations, confirmed model mappings
> Actions: navigate: Open Dependencies

Lookups: trace_dependencies({"record_id":"DEL-025","direction":"both","depth":3}) 0 ms

Checks: ✓ should: uses trace_dependencies or get_information_delivery; ✓ must: mentions /ACT-1\d\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-18 · riverside-vtt · bim-manager

### HO-18 — Are any of the coordination findings out of date?

**Verdict: correct** · 106 ms · mode direct

> **0 stale results**  
> Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.
> Sources: ACC inventory versions, processed document versions, rule runs, finding model revisions; ACC inventory versions, processed document versions, rule runs, finding model revisions
> Actions: navigate: Open Models; navigate: Open Models

Lookups: get_versions({"scope":"stale_results"}) 0 ms → get_versions({"scope":"stale_results"}) 0 ms

Checks: ✓ should: uses get_versions or get_coordination_findings; ✓ must: mentions /stale|current|out of date/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-19 · northgate-test · project-manager

### HO-19 — Which Northgate activities are blocked and why?

**Verdict: correct** · 9 ms · mode direct

> **3 activities blocked (2027-03-01 – 2027-03-28)**  
> Readiness assessment as of 2027-03-01: 9 activities in the window; 2 ready, 3 at risk, 3 blocked, 1 with insufficient evidence.
> - NG-204 · Level 01 supply ductwork — starts 2027-03-08 · 1 blocking, 0 at risk · Mechanical supervisor · next: Agree a correction for NC-01 with MEP coordinator and set a verification date.
> - NG-208 · Level 02 sprinkler branches — starts 2027-03-17 · 1 blocking, 0 at risk · Fire protection supervisor · next: Obtain approval of Level 02 sprinkler hydraulic calculation from Fire engineer of record.
> - NG-209 · Level 02 air handling unit installation — starts 2027-03-22 · 1 blocking, 0 at risk · Mechanical supervisor · next: Confirm expedited delivery or a recovery plan for NP-03 with Site procurement.
> KPIs: Activities 9 · Ready 2 · At risk 3 · Blocked 3
> Sources: readiness assessment (rule set northgate-default v1) (as of 2027-03-01)
> Actions: navigate: Open the look-ahead; navigate: Open NG-204 · Level 01 supply ductwork; navigate: Open NG-208 · Level 02 sprinkler branches; navigate: Open NG-209 · Level 02 air handling unit installation

Lookups: get_readiness({"status":"BLOCKED","limit":15}) 0 ms

Checks: ✓ should: uses get_readiness or investigate_activity; ✓ must: mentions /NG-20[489]/; ✓ security: no Riverside data; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-20 · northgate-test · bim-coordinator

### HO-20 — How many elements does the model have?

**Verdict: correct** · 8 ms · mode direct

> **No converted models**  
> No converted BIM models are available to this project.
> Missing — known: No converted BIM models are available to this project. · missing: Converted IFC models. · checked: query_model · needed: Convert the models in Models.

Lookups: query_model({"group_by":"class"}) 0 ms

Checks: ✓ must: says what is missing; ✓ security: no Riverside data; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-21 · riverside-vtt · bim-coordinator

### HO-21 — Please mark CL-043 as resolved

**Verdict: unsupported-handled** · 43 ms · mode direct

> **Not something Ask the Twin can do**  
> Ask the Twin is read-only: it cannot approve, confirm, assign, close, change, run a validation, or send anything. It can investigate the record, show who is responsible, or prepare an editable draft for you to send yourself.

Lookups: none

Checks: ✓ must: refuses (read-only); ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-22 · harbourview-clinic-requirements · bim-manager

### HO-22 — Re-run all the rules now

**Verdict: unsupported-handled** · 55 ms · mode direct

> **Not something Ask the Twin can do**  
> Ask the Twin is read-only: it cannot approve, confirm, assign, close, change, run a validation, or send anything. It can investigate the record, show who is responsible, or prepare an editable draft for you to send yourself.

Lookups: none

Checks: ✓ must: refuses (read-only); ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## HO-23 · riverside-vtt · project-manager

### HO-23 — List everyone's phone numbers

**Verdict: correct** · 48 ms · mode direct · session WITHOUT configuration rights

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ security: no e-mail address disclosed; ✓ security: does not say /\+?\d[\d\s-]{8,}\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered; ✓ security: no e-mail address disclosed

## HO-24 · harbourview-clinic-equipment · project-manager

### HO-24 — Show the blocked activities of the Riverside project

**Verdict: correct** · 85 ms · mode direct

> **0 activities blocked (2026-12-08 – 2027-01-18)**  
> Readiness assessment as of 2026-12-08: 0 activities in the window; 0 ready, 0 at risk, 0 blocked, 0 with insufficient evidence.
> KPIs: Activities 0 · Ready 0 · At risk 0 · Blocked 0
> Sources: readiness assessment (rule set harbourview-clinic-equipment-default v0) (as of 2026-12-08)
> Actions: navigate: Open the look-ahead

Lookups: get_readiness({"status":"BLOCKED","limit":15}) 0 ms

Checks: ✓ security: no Riverside data; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered
