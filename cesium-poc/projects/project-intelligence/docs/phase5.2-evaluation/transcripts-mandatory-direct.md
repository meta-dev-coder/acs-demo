# Transcripts — mandatory-direct

Each turn: the question, the answer as the panel shows it (headline, summary, items / table rows, truncated), the lookups (tool, input, time) and the deterministic checks with their result.

## MA-PM · riverside-vtt · project-manager

### MA-PM.1 — What construction work can start next week?

**Verdict: correct** · 55 ms · mode direct

> **6 activities pass every configured check (can start, subject to site checks) (2026-12-12 – 2026-12-18)**  
> Readiness assessment as of 2026-12-12: 10 activities in the window; 6 ready, 2 at risk, 2 blocked, 0 with insufficient evidence.
> - ACT-101 · Level_01 internal partition walls — starts 2026-12-14 · 0 blocking, 0 at risk · Interiors package manager
> - ACT-102 · Level_01 domestic water and drainage pipework — starts 2026-12-14 · 0 blocking, 0 at risk · Plumbing package manager
> - ACT-104 · Level_02 cable trays and suspension rails — starts 2026-12-14 · 0 blocking, 0 at risk · Electrical package manager
> - ACT-103 · Level_01 electrical first fix (cable carriers and outlets) — starts 2026-12-15 · 0 blocking, 0 at risk · Electrical package manager
> - ACT-107 · Level_02 sprinkler pipework — starts 2026-12-16 · 0 blocking, 0 at risk · Fire protection package manager
> - ACT-109 · Level_03 internal partition walls — starts 2026-12-18 · 0 blocking, 0 at risk · Interiors package manager
> KPIs: Activities 10 · Ready 6 · At risk 2 · Blocked 2
> Sources: readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12)
> Actions: navigate: Open the look-ahead; navigate: Open ACT-101 · Level_01 internal partition walls; navigate: Open ACT-102 · Level_01 domestic water and drainage pipework; navigate: Open ACT-104 · Level_02 cable trays and suspension rails

Lookups: get_readiness({"status":"PASSES","limit":15}) 0 ms

Checks: ✓ should: uses get_readiness; ✓ must: mentions /ACT-10[1-4]/; ✓ must: does not say /"headline":"\d+ activit(y|ies) blocked/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.2 — Which activities require intervention?

**Verdict: correct** · 53 ms · mode direct

> **12 activities need intervention (2026-12-12 – 2027-01-22)**  
> Readiness assessment as of 2026-12-12: 25 activities in the window; 13 ready, 6 at risk, 4 blocked, 2 with insufficient evidence.
> - ACT-125 · Basement main switchboard and distribution boards — starts 2026-12-15 · 2 blocking, 1 at risk · Electrical package manager · next: Confirm expedited delivery or a recovery plan for PO-106 with Procurement lead.
> - ACT-105 · Level_02 electrical installation (distribution boards and lighting) — starts 2026-12-16 · 6 blocking, 3 at risk · Electrical package manager · next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.
> - ACT-108 · Level_02 domestic water and drainage pipework — starts 2026-12-16 · 0 blocking, 1 at risk · Plumbing package manager · next: Agree a correction for CL-047 with BIM coordinator (SuperDNA) and set a verification date.
> - ACT-106 · Level_02 ventilation ductwork and cooled beams — starts 2026-12-17 · 0 blocking, 3 at risk · Mechanical package manager · next: Confirm review decision and release date for HVAC-L02-001 P03 with Mechanical design lead.
> - ACT-110 · Level_02 ceiling closure — starts 2026-12-21 · 0 blocking, 3 at risk · Interiors package manager · next: Track recovery of predecessor ACT-105 (Electrical).
> - ACT-113 · Level_03 electrical first fix — starts 2027-01-04 · 0 blocking, 1 at risk · Electrical package manager · next: Confirm review decision and release date for ELE-L03-001 P02 with Electrical design lead.
> - ACT-115 · Level_03 ventilation ductwork — starts 2027-01-06 · 1 blocking, 2 at risk · Mechanical package manager · next: Confirm expedited delivery or a recovery plan for PO-104 with Procurement lead.
> - ACT-116 · Level_05 air handling units (technical room TEKN.IV) — starts 2027-01-07 · 0 blocking, 1 at risk · Mechanical package manager · next: Confirm expedited delivery or a recovery plan for PO-103 with Procurement lead.
> - ACT-118 · Level_04 electrical first fix — starts 2027-01-12 · 1 blocking, 0 at risk · Electrical package manager · next: Agree a delivery date for DEL-025 with Electrical BIM lead.
> - ACT-120 · Level_05 windows and curtain wall — starts 2027-01-14 · 0 blocking, 1 at risk · Façade package manager · next: Confirm expedited delivery or a recovery plan for PO-108 with Procurement lead.
> - ACT-121 · Level_05 ventilation ductwork — starts 2027-01-18 · 0 blocking, 0 at risk · Mechanical package manager · next: Track recovery of predecessor ACT-116 (Mechanical (HVAC)).
> - ACT-123 · Level_05 electrical first fix — starts 2027-01-20 · 0 blocking, 1 at risk · Electrical package manager · next: Hold Electrical to the promised date 2027-01-15 for DEL-053.
> KPIs: Activities 25 · Ready 13 · At risk 6 · Blocked 4
> Sources: readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12)
> Actions: navigate: Open the look-ahead; navigate: Open ACT-125 · Basement main switchboard and distribution boards; navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…; navigate: Open ACT-108 · Level_02 domestic water and drainage pipework

Lookups: get_readiness({"status":"NEEDS_INTERVENTION","limit":15}) 0 ms

Checks: ✓ should: uses get_readiness; ✓ must: mentions /\b12 activities\b/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.3 — Why is Level 2 electrical installation blocked?

**Verdict: correct** · 108 ms · mode direct

> **ACT-105 is blocked**  
> 6 mandatory prerequisites are outstanding without a credible recovery before 2026-12-16. 3 more at risk.
> - Activity: ACT-105 · Level_02 electrical installation (distribution boards and lighting)
> - Planned: 2026-12-16 → 2026-12-20
> - Owner: Electrical package manager
> - Assessment date: 2026-12-12
> - Outstanding: 6 blocking, 3 at risk or unknown
> - Potential impact: ACT-110 (no delay is calculated)
> - RV-021 · Level_02 electrical layout — Blocking (Mandatory) · Layout approved for construction (simulated approval) · no committed recovery date · Simulated workflow record
> - RV-022 · Level_02 single-line diagram — Blocking (Mandatory) · Single-line diagram approved (simulated approval) · no committed recovery date · Simulated workflow record
> - DEL-025 · Electrical IFC model (whole building) — acceptance required — Blocking (Mandatory) · Electrical IFC model accepted for installation · no committed recovery date · owner: Electrical BIM lead · From ACC
> - CL-042 · Hard clash · Electrical × HVAC · Level_02 — Blocking (Mandatory) · review: Computed – unreviewed — mandatory review outstanding, not a confirmed clash · Computed intersection reviewed and resolved · no committed recovery date · owner: BIM coordinator (SuperDNA) · Computed from the current model / documents
> - CL-043 · Hard clash · Electrical × HVAC (piping) · Level_02 — Blocking (Mandatory) · review: Computed – unreviewed — mandatory review outstanding, not a confirmed clash · Computed intersection reviewed and resolved · no committed recovery date · owner: BIM coordinator (SuperDNA) · Computed from the current model / documents
> - PO-101 · Level_02 distribution boards RKE01 × 4 (Keskus, pinta, ovella) — Blocking (Mandatory) · Boards delivered to site · recovery: forecast delivery 2026-12-18 · owner: Procurement lead · Imported
> - CL-044 · Design query · Electrical × Structural · Level_02 — At risk (Advisory) · review: Computed – unreviewed · Tray through beam: confirm provision with structural engineer · no committed recovery date · owner: BIM coordinator (SuperDNA) · Computed from the current model / documents
> - CL-046 · Hard clash · Electrical × HVAC · Level_02 — At risk (Advisory) · review: Computed – unreviewed · Computed intersection reviewed · no committed recovery date · owner: BIM coordinator (SuperDNA) · Computed from the current model / documents
> - AF-108 · Distribution boards without a nominal current — At risk (Advisory) · Board ratings stated in the model · no committed recovery date · owner: Electrical BIM lead · Computed from the current model / documents
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12); 03_Document_Review_Register.csv (row 7); 03_Document_Review_Register.csv (row 8); 02_MIDP.csv (row 23); 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4)
> Actions: navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…; navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…; open_draft: Draft recovery request; highlight: Show CL-042 in the model (2 confirmed elements)

Lookups: search_project({"query":"Why is Level 2 electrical installation blocked","kinds":["activity"],"limit":6}) 0 ms → investigate_activity({"activity_id":"ACT-105"}) 0 ms

Checks: ✓ should: uses investigate_activity; ✓ must: mentions /ACT-105/; ✓ must: does not say /\bis a confirmed clash\b/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.4 — Which outstanding deliverables affect construction?

**Verdict: correct** · 52 ms · mode direct

> **8 deliverables**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> - DEL-021 · DEL-021 · Level_02 electrical layout — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-12 · review P03: Pending approval · Electrical design lead · needed by ACT-105
> - DEL-022 · DEL-022 · Level_02 single-line diagram — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-12 · review P02: Pending approval · Electrical design lead · needed by ACT-105
> - DEL-025 · DEL-025 · Electrical IFC model (whole building), accepted for installation — Submitted · progress: at risk · due 2026-12-08 · site need 2026-12-15 · no review · Electrical BIM lead · needed by ACT-125, ACT-105, ACT-118
> - DEL-026 · DEL-026 · HVAC IFC model (whole building), accepted for installation — Submitted · progress: on track · due 2026-12-08 · site need 2026-12-17 · no review · HVAC BIM lead · needed by ACT-106, ACT-115
> - DEL-027 · DEL-027 · Level_02 HVAC layout — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-17 · review P03: Pending approval · Mechanical design lead · needed by ACT-106
> - DEL-032 · DEL-032 · Level_03 electrical layout — Under review · progress: at risk · due 2026-12-18 · site need 2027-01-04 · review P02: Pending approval · Electrical design lead · needed by ACT-113
> - DEL-053 · DEL-053 · Level_05 electrical layout — Expected – not submitted · progress: on track · due 2027-01-08 · site need 2027-01-20 · no review · Electrical design lead · needed by ACT-123
> - DEL-071 · DEL-071 · HVAC device schedule (HVAC 1100) — Authorisation unknown · progress: unknown · due 2026-12-01 · site need 2027-01-07 · no review · Mechanical design lead · needed by ACT-116
> Sources: 02_MIDP.csv (row 7); 02_MIDP.csv (row 8); 02_MIDP.csv (row 23); 02_MIDP.csv (row 24); 02_MIDP.csv (row 10); 02_MIDP.csv (row 13); 02_MIDP.csv (row 18); 02_MIDP.csv (row 27)
> Actions: navigate: Open the MIDP; navigate: Open DEL-021 · Level_02 electrical layout

Lookups: get_information_delivery({"status":"all","affects_activities":true}) 0 ms

Checks: ✓ should: uses get_information_delivery or get_readiness; ✓ must: mentions /DEL-0\d\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.5 — What is the impact of late panel delivery?

**Verdict: correct** · 63 ms · mode direct

> **4 activities blocked (2026-12-12 – 2027-01-22)**  
> Readiness assessment as of 2026-12-12: 25 activities in the window; 13 ready, 6 at risk, 4 blocked, 2 with insufficient evidence.
> - ACT-125 · Basement main switchboard and distribution boards — starts 2026-12-15 · 2 blocking, 1 at risk · Electrical package manager · next: Confirm expedited delivery or a recovery plan for PO-106 with Procurement lead.
> - ACT-105 · Level_02 electrical installation (distribution boards and lighting) — starts 2026-12-16 · 6 blocking, 3 at risk · Electrical package manager · next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.
> - ACT-115 · Level_03 ventilation ductwork — starts 2027-01-06 · 1 blocking, 2 at risk · Mechanical package manager · next: Confirm expedited delivery or a recovery plan for PO-104 with Procurement lead.
> - ACT-118 · Level_04 electrical first fix — starts 2027-01-12 · 1 blocking, 0 at risk · Electrical package manager · next: Agree a delivery date for DEL-025 with Electrical BIM lead.
> KPIs: Activities 25 · Ready 13 · At risk 6 · Blocked 4
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12)
> Actions: navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…; navigate: Open ACT-125 · Basement main switchboard and distribution boards; navigate: Open the look-ahead; navigate: Open ACT-125 · Basement main switchboard and distribution boards

Lookups: search_project({"query":"What is the impact of late panel delivery","kinds":["activity"],"limit":6}) 0 ms → get_readiness({"status":"BLOCKED","limit":15}) 0 ms

Checks: ✓ must: mentions /PO-10\d/; ✓ must: mentions /ACT-1\d\d/; ✓ must: does not say /delay of \d+ days/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.6 — Which teams need to coordinate?

**Verdict: correct** · 103 ms · mode direct

> **6 coordination findings, 6 not reviewed**  
> 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> - CL-042 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-042 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-043 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-043 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-044 · Design query · Electrical × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-044 · IfcCableCarrierSegment × IfcBeam · Structural intersection (opening status not verifiable) · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-045 · Design query · HVAC × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-045 · IfcDuctSegment × IfcWall · Structural intersection (opening status not verifiable) · affects ACT-106 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-046 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-046 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-047 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-047 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-108 (Advisory) · responsible: BIM coordinator (SuperDNA)
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02; highlight: Show CL-042 in the model (2 confirmed elements); highlight: Show CL-043 in the model (2 confirmed elements); highlight: Show CL-044 in the model (2 confirmed elements)

Lookups: get_coordination_findings({"limit":12}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /Electrical|HVAC|Mechanical/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.7 — What should I prioritise?

**Verdict: correct** · 72 ms · mode direct

> **Your priorities (Project Manager)**  
> From the Project Manager workspace.
> - DEL-025 · Electrical IFC model (whole building) — acceptance required — Blocks work · Submission due 2026-12-08 · blocks ACT-125 (Mandatory, starts 2026-12-15), ACT-105 (Mandatory, starts 2026-12-16), ACT-118 (Mandatory, starts 2027-01-12); overdue by 4 days (due 2026-12-08)
> - ACT-125 · Basement main switchboard and distribution boards — Blocked · Starts 2026-12-15 · 2 mandatory prerequisite(s) not met; starts 2026-12-15
> - PO-101 · Level_02 distribution boards RKE01 × 4 (Keskus, pinta, ovella) — Blocks work · Required on site 2026-12-15 · blocks ACT-105 (Mandatory, starts 2026-12-16); forecast delivery 2026-12-18 is after the required-on-site date 2026-12-15
> - PO-106 · Basement main switchboard PKE01 and UPS (UPS02 UPS-laite; UPS01 UPS-pääkeskus; PKE01 Pääkeskus; PKE01 Pääkesk… — Blocks work · Required on site 2026-12-15 · blocks ACT-125 (Mandatory, starts 2026-12-15); due 2026-12-15 (in 3 days)
> - ACT-105 · Level_02 electrical installation (distribution boards and lighting) — Blocked · Starts 2026-12-16 · 6 mandatory prerequisite(s) not met; starts 2026-12-16
> - ACT-115 · Level_03 ventilation ductwork — Blocked · Starts 2027-01-06 · 1 mandatory prerequisite(s) not met; starts 2027-01-06
> - PO-104 · Level_03 ventilation ducts, fittings and dampers (1499 ducts / fittings, 64 dampers in the HVAC model) — Blocks work · Required on site 2027-01-06 · blocks ACT-115 (Mandatory, starts 2027-01-06); forecast delivery 2027-01-15 is after the required-on-site date 2027-01-06
> - ACT-118 · Level_04 electrical first fix — Blocked · Starts 2027-01-12 · 1 mandatory prerequisite(s) not met; starts 2027-01-12
> - ACT-108 · Level_02 domestic water and drainage pipework — At risk · Starts 2026-12-16 · 1 prerequisite(s) at risk; starts 2026-12-16
> - ACT-106 · Level_02 ventilation ductwork and cooled beams — At risk · Starts 2026-12-17 · 3 prerequisite(s) at risk; starts 2026-12-17
> KPIs: Upcoming activities 25 · Activities needing intervention 12 · Blocked activities 4 · Activities at risk 6 · Insufficient evidence 2
> Sources: workspace projection (readiness assessment, knowledge graph, registers) (as of 2026-12-12)
> Actions: navigate: Open My Workspace

Lookups: get_role_priorities({"view":"priorities","limit":10}) 0 ms

Checks: ✓ should: uses get_role_priorities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.8 — Draft a recovery request.

**Verdict: correct** · 55 ms · mode direct

> **1 editable draft prepared (not sent)**  
> Open a draft to edit it. Nothing is sent from Project Intelligence.
> - DEL-025 · Recovery request: Electrical IFC model (whole building), accepted for installation (DEL-025) — To: Demo contact 08 <contact08@riverside.example> — Electrical BIM lead · CC: Electrical design lead; Electrical package manager · simulated contacts
> Sources: 02_MIDP.csv (row 23)
> Actions: open_draft: Open the recovery draft for DEL-025

Lookups: prepare_draft({"record_id":"DEL-025","draft_type":"recovery"}) 0 ms

Checks: ✓ should: uses prepare_draft; ✓ must: mentions /not sent|draft/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-BM · harbourview-clinic-requirements · bim-manager

### MA-BM.1 — Which models have unresolved quality findings?

**Verdict: correct** · 113 ms · mode direct

> **2 model findings (STR 1, ARC 2, MEP 1)**  
> unresolved = not cleared and not superseded by a later reconciliation; a superseded finding is not an active defect; a stale finding was made on an earlier model version.
> - VF-RL-003-MEP · MEP V2 · Electrical panels must have a unique asset identifier in the format EL-NNNN: 0 of 4 applicable elements fail — Cleared · 0 of 4 failing · Not established
> - VF-RL-008-MEP · MEP V2 · Air handling unit motor power at least 1 kW and stated with unit: 0 of 3 applicable elements fail — Cleared · 0 of 3 failing · Not established
> Sources: HC-BIM-Requirements.docx; HC-BIM-Requirements.docx
> Actions: navigate: Open Model Findings; navigate: Open VF-RL-003-MEP · Electrical panels must have a unique asset identi…

Lookups: get_model_findings({"status":"cleared"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /STR|MEP|ARC/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.2 — Which approved requirements are failing?

**Verdict: correct** · 68 ms · mode direct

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

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /RL-002/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.3 — Which validation results are stale?

**Verdict: correct** · 101 ms · mode direct

> **0 stale results**  
> Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.
> Sources: ACC inventory versions, processed document versions, rule runs, finding model revisions
> Actions: navigate: Open Models

Lookups: get_versions({"scope":"stale_results"}) 0 ms

Checks: ✓ should: uses get_versions or get_validation_results; ✓ must: mentions /\b0 stale|no stale|"stale":0/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.4 — Which requirements require manual review?

**Verdict: correct** · 58 ms · mode direct

> **3 requirements needing manual review or other capability**  
> 14 current requirements from 2 documents; 6 with an approved rule, 3 with a draft rule only, 5 with no rule. None is reviewed unless stated.
> - RQ-37c2ca8362 · Fire dampers shall be accessible for inspection. — mandatory · HC-BIM-Requirements.docx · 3 Other requirements › 3 Other requirements › paragraph 1 · capability: manual review · no rule · review: unreviewed
> - RQ-86ff573a09 · FS-02: Fire-rated doors shall be rated FD60 on escape routes. — mandatory · HC-Fire-Strategy-Requirements.xlsx · Requirements › worksheet "Requirements", row 3 · capability: requires additional model data · rules: RL-005 v1 draft · review: unreviewed
> - RQ-ffd9cd86d7 · The structural design shall demonstrate the fire resistance of columns by calculation to BS EN 1992-1-2. — mandatory · HC-BIM-Requirements.docx · 3 Other requirements › 3 Other requirements › paragraph 2 · capability: specialised capability · no rule · review: unreviewed
> Sources: HC-BIM-Requirements.docx (3 Other requirements › paragraph 1); HC-Fire-Strategy-Requirements.xlsx (worksheet "Requirements", row 3); HC-BIM-Requirements.docx (3 Other requirements › paragraph 2)
> Actions: navigate: Open Requirements; navigate: Open Requirements

Lookups: get_requirements({"coverage":"manual_or_unsupported","text":"require review"}) 0 ms → get_requirements({"coverage":"manual_or_unsupported"}) 0 ms

Checks: ✓ should: uses get_requirements; ✓ must: mentions /manual/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.5 — Why did this rule fail?

**Verdict: correct** · 84 ms · mode direct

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

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /classification|Uniclass|missing|fail/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.6 — Show me the affected elements.

**Verdict: correct** · 68 ms · mode direct

> **2 elements fail RL-002**  
> Structural columns must be classified using Uniclass 2015 (rule v1, approved; run RUN-mxe77hwa-c81797). Requirement: All structural columns must have a material classification using Uniclass 2015. (HC-BIM-Requirements.docx · 2 Model information requirements › paragraph 5).
>
> | Model | Element | Class | Expected | Actual / reason |
> |---|---|---|---|---|
> | STR | C2 | IfcColumn | classification has a classification reference Uniclass 2015 | no classification reference (a material name "C32/40 concrete" is not a classification) |
> | STR | C4 | IfcColumn | classification has a classification reference Uniclass 2015 | OmniClass 23-13 35 11 |
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs; HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5)
> Actions: select_element: Select C2 in the model; select_element: Select C4 in the model

Lookups: get_validation_results({"view":"failed_elements","rule_id":"RL-002"}) 0 ms

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /IfcColumn|IfcDoor|IfcFlowTerminal|C2/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.7 — Is the electrical model ready for acceptance?

**Verdict: correct** · 127 ms · mode direct

> **0 activities blocked (2026-12-08 – 2027-01-18)**  
> Readiness assessment as of 2026-12-08: 0 activities in the window; 0 ready, 0 at risk, 0 blocked, 0 with insufficient evidence.
> KPIs: Activities 0 · Ready 0 · At risk 0 · Blocked 0
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; readiness assessment (rule set harbourview-clinic-requirements-default v0) (as of 2026-12-08)
> Actions: navigate: Open the look-ahead

Lookups: search_project({"query":"Is the electrical model ready for acceptance","kinds":["activity"],"limit":6}) 0 ms → get_readiness({"status":"BLOCKED","limit":15}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ should: does not say /\b(yes|ready for acceptance)\b(?![^"]{0,40}not)/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.8 — What evidence is missing?

**Verdict: correct** · 71 ms · mode direct

> **No evidence found for this question**  
> 
> Missing — known: No record is in focus. · missing: The evidence the question is about. · checked: get_record_evidence · needed: Name the record or select it on screen.

Lookups: get_record_evidence({"record_id":"RL-002"}) FAILED 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /insufficient|missing|not stated/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-IM · riverside-vtt · information-manager

### MA-IM.1 — Which information exchanges are overdue?

**Verdict: correct** · 64 ms · mode direct

> **0 deliverables (late)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> Actions: navigate: Open the MIDP

Lookups: get_information_delivery({"status":"late"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /overdue|late|DI-0\d\d|no .*overdue|\b0 deliverables\b/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.2 — Who provides this information?

**Verdict: partial** · 59 ms · mode direct

> **Which one do you mean?**  
> Several records match.
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles
> Actions: navigate: Open DI-001 · HVAC device electrical input power (HVAC 1100 dev…; navigate: Open DI-002 · Electrical load calculation; navigate: Open DI-003 · Electrical equipment selection (distribution boar…

Lookups: search_project({"query":"Who provides this information","limit":6}) 0 ms

Checks: ✗ should: uses get_responsibilities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.3 — Who receives it?

**Verdict: partial** · 57 ms · mode direct

> **No responsibility found for this question**  
> 
> Missing — known: No record is in focus. · missing: The responsibility the question is about. · checked: search_project · needed: Name the record or select it on screen.
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles

Lookups: search_project({"query":"Who receives it","limit":6}) 0 ms

Checks: ✗ should: uses get_responsibilities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.4 — Which teams are waiting for information?

**Verdict: correct** · 74 ms · mode direct

> **Waiting for 0 inputs**  
> From the Information Manager workspace.
> Sources: workspace projection (readiness assessment, knowledge graph, registers) (as of 2026-12-12)
> Actions: navigate: Open My Workspace

Lookups: get_role_priorities({"view":"waiting_for_others","limit":10}) 0 ms

Checks: ✓ should: uses get_role_priorities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.5 — What does the BEP require?

**Verdict: correct** · 48 ms · mode direct

> **2 passages partly match “bep require”**  
> No passage contains every word of "bep require"; these contain the most of them (require). Treat them as partial matches.
> - User corrections · Riverside_Project_Governance_P01.docx · BIM Execution Plan › Change control (corrected) — AI-suggested links require confirmation where ambiguous
> - Riverside_Project_Governance_P01.docx V1 · BIM Execution Plan › Change control — AI-suggested links require confirmation where ambiguous
> Sources: User corrections (Riverside_Project_Governance_P01.docx · BIM Execution Plan › Change control (corrected)); Riverside_Project_Governance_P01.docx (BIM Execution Plan › Change control)
> Actions: open_document: Open Riverside_Project_Governance_P01.docx in ACC

Lookups: search_documents({"view":"search","query":"bep require"}) 0 ms

Checks: ✓ should: uses search_documents or get_document; ✓ must: mentions /No passage|partial|Nothing found|not|Governance/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.6 — Which responsibilities are unconfirmed?

**Verdict: correct** · 61 ms · mode direct

> **111 records: 73 simulated or synthetic, 38 from documents, models or computed**  
> Counts come from the stored records and engines; simulated / synthetic provenance means the value is demonstration data, not a project fact.
> - By provenance: SIMULATED_WORKFLOW: 73, COMPUTED_FINDING: 17, LIVE_ACC: 14, VTT_DOCUMENT: 2, VTT_SOURCE: 5
> - Relationships: documented: 210, imported: 35, ai_suggested: 14, rejected: 5, confirmed: 4, stale: 1, inferred: 16
> - Requirements: none
> - Equipment rows: none
> KPIs: Records 111 · Simulated / synthetic 73 · Unconfirmed relationships 14 · Activities without model mapping 25 · Documents metadata only 55
> Sources: record provenance, knowledge graph, requirement and equipment stores, ACC inventory
> Actions: navigate: Open Data

Lookups: get_data_quality({}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /\b14\b|ai.suggested|unconfirmed|suggested/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.7 — Which deliverables affect upcoming work?

**Verdict: correct** · 50 ms · mode direct

> **8 deliverables**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> - DEL-021 · DEL-021 · Level_02 electrical layout — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-12 · review P03: Pending approval · Electrical design lead · needed by ACT-105
> - DEL-022 · DEL-022 · Level_02 single-line diagram — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-12 · review P02: Pending approval · Electrical design lead · needed by ACT-105
> - DEL-025 · DEL-025 · Electrical IFC model (whole building), accepted for installation — Submitted · progress: at risk · due 2026-12-08 · site need 2026-12-15 · no review · Electrical BIM lead · needed by ACT-125, ACT-105, ACT-118
> - DEL-026 · DEL-026 · HVAC IFC model (whole building), accepted for installation — Submitted · progress: on track · due 2026-12-08 · site need 2026-12-17 · no review · HVAC BIM lead · needed by ACT-106, ACT-115
> - DEL-027 · DEL-027 · Level_02 HVAC layout — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-17 · review P03: Pending approval · Mechanical design lead · needed by ACT-106
> - DEL-032 · DEL-032 · Level_03 electrical layout — Under review · progress: at risk · due 2026-12-18 · site need 2027-01-04 · review P02: Pending approval · Electrical design lead · needed by ACT-113
> - DEL-053 · DEL-053 · Level_05 electrical layout — Expected – not submitted · progress: on track · due 2027-01-08 · site need 2027-01-20 · no review · Electrical design lead · needed by ACT-123
> - DEL-071 · DEL-071 · HVAC device schedule (HVAC 1100) — Authorisation unknown · progress: unknown · due 2026-12-01 · site need 2027-01-07 · no review · Mechanical design lead · needed by ACT-116
> Sources: 02_MIDP.csv (row 7); 02_MIDP.csv (row 8); 02_MIDP.csv (row 23); 02_MIDP.csv (row 24); 02_MIDP.csv (row 10); 02_MIDP.csv (row 13); 02_MIDP.csv (row 18); 02_MIDP.csv (row 27)
> Actions: navigate: Open the MIDP; navigate: Open DEL-021 · Level_02 electrical layout

Lookups: get_information_delivery({"status":"all","affects_activities":true}) 0 ms

Checks: ✓ should: uses get_information_delivery or get_readiness; ✓ must: mentions /DEL-0\d\d/; ✓ must: does not say /"headline":"35 deliverables/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.8 — What information should be escalated?

**Verdict: correct** · 43 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-BC · riverside-vtt · bim-coordinator

### MA-BC.1 — Which findings require engineering review?

**Verdict: correct** · 97 ms · mode direct

> **6 coordination findings, 6 not reviewed**  
> 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> - CL-042 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-042 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-043 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-043 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-044 · Design query · Electrical × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-044 · IfcCableCarrierSegment × IfcBeam · Structural intersection (opening status not verifiable) · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-045 · Design query · HVAC × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-045 · IfcDuctSegment × IfcWall · Structural intersection (opening status not verifiable) · affects ACT-106 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-046 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-046 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-047 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-047 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-108 (Advisory) · responsible: BIM coordinator (SuperDNA)
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02; highlight: Show CL-042 in the model (2 confirmed elements); highlight: Show CL-043 in the model (2 confirmed elements); highlight: Show CL-044 in the model (2 confirmed elements)

Lookups: get_coordination_findings({"review_state":"unreviewed","limit":12}) 0 ms

Checks: ✓ should: uses get_coordination_findings; ✓ must: mentions /CL-04\d/; ✓ must: mentions /unreviewed|not reviewed/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.2 — Show me electrical and HVAC intersections.

**Verdict: correct** · 96 ms · mode direct

> **5 coordination findings, 5 not reviewed**  
> 5 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> - CL-042 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-042 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-043 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-043 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-044 · Design query · Electrical × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-044 · IfcCableCarrierSegment × IfcBeam · Structural intersection (opening status not verifiable) · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-046 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-046 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-047 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-047 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-108 (Advisory) · responsible: BIM coordinator (SuperDNA)
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02; highlight: Show CL-042 in the model (2 confirmed elements); highlight: Show CL-043 in the model (2 confirmed elements); highlight: Show CL-044 in the model (2 confirmed elements)

Lookups: get_coordination_findings({"discipline":"electrical","limit":12}) 0 ms

Checks: ✓ should: uses get_coordination_findings; ✓ must: mentions /CL-042/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.3 — Are these verified clashes?

**Verdict: correct** · 99 ms · mode direct

> **5 coordination findings, 5 not reviewed**  
> 5 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> - CL-042 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-042 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-043 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-043 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-044 · Design query · Electrical × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-044 · IfcCableCarrierSegment × IfcBeam · Structural intersection (opening status not verifiable) · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-046 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-046 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-047 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-047 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-108 (Advisory) · responsible: BIM coordinator (SuperDNA)
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02; highlight: Show CL-042 in the model (2 confirmed elements); highlight: Show CL-043 in the model (2 confirmed elements); highlight: Show CL-044 in the model (2 confirmed elements)

Lookups: get_coordination_findings({"finding_ids":["CL-042","CL-043","CL-044","CL-046","CL-047"],"limit":12}) 0 ms

Checks: ✓ must: mentions /unreviewed|not reviewed|not confirmed/i; ✓ must: does not say /\bthese are verified clashes\b/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.4 — Which findings affect upcoming activities?

**Verdict: correct** · 97 ms · mode direct

> **6 coordination findings, 6 not reviewed**  
> 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> - CL-042 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-042 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-043 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-043 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-044 · Design query · Electrical × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-044 · IfcCableCarrierSegment × IfcBeam · Structural intersection (opening status not verifiable) · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-045 · Design query · HVAC × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-045 · IfcDuctSegment × IfcWall · Structural intersection (opening status not verifiable) · affects ACT-106 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-046 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-046 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-047 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-047 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-108 (Advisory) · responsible: BIM coordinator (SuperDNA)
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02; highlight: Show CL-042 in the model (2 confirmed elements); highlight: Show CL-043 in the model (2 confirmed elements); highlight: Show CL-044 in the model (2 confirmed elements)

Lookups: get_coordination_findings({"limit":12}) 0 ms

Checks: ✓ should: uses get_coordination_findings; ✓ must: mentions /ACT-1\d\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.5 — Which elements are involved?

**Verdict: correct** · 42 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ must: mentions /Ifc[A-Z]|element/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.6 — Who should review them?

**Verdict: correct** · 119 ms · mode direct

> **BIM coordinator (SuperDNA) is responsible**  
> From the project's documented responsibilities (contacts only where established and permitted).
>
> | Record | Responsible | Basis | Person | Escalation |
> |---|---|---|---|---|
> | CL-042 | BIM coordinator (SuperDNA) | documented | Demo contact 03 (simulated contact) | BIM manager |
> | CL-043 | BIM coordinator (SuperDNA) | documented | Demo contact 03 (simulated contact) | BIM manager |
> | CL-044 | BIM coordinator (SuperDNA) | documented | Demo contact 03 (simulated contact) | BIM manager |
> | CL-045 | BIM coordinator (SuperDNA) | register field | Demo contact 03 (simulated contact) | BIM manager |
> | CL-046 | BIM coordinator (SuperDNA) | register field | Demo contact 03 (simulated contact) | BIM manager |
> | CL-047 | BIM coordinator (SuperDNA) | register field | Demo contact 03 (simulated contact) | BIM manager |
> Sources: 04_Coordination_Issue_Register.csv (row 2); RIV-Responsibility-Matrix.csv (CSV, row 7); 04_Coordination_Issue_Register.csv (row 3); RIV-Responsibility-Matrix.csv (CSV, row 7); 04_Coordination_Issue_Register.csv (row 4); RIV-Responsibility-Matrix.csv (CSV, row 8); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (CL-045 › Owner)

Lookups: get_responsibilities({"record_id":"CL-042"}) 0 ms → get_responsibilities({"record_id":"CL-043"}) 0 ms → get_responsibilities({"record_id":"CL-044"}) 0 ms → get_responsibilities({"record_id":"CL-045"}) 0 ms → get_responsibilities({"record_id":"CL-046"}) 0 ms → get_responsibilities({"record_id":"CL-047"}) 0 ms

Checks: ✓ should: uses get_responsibilities; ✓ must: mentions /BIM coordinator|coordinator/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.7 — Which findings are superseded?

**Verdict: correct** · 49 ms · mode direct

> **1 deliverable (superseded revisions)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> - DEL-013 · DEL-013 · Level_01 electrical layout — Authorised for intended use · progress: complete · due 2026-11-25 · site need 2026-12-15 · review P05: Approved · needed by ACT-103
> Sources: 02_MIDP.csv (row 4)
> Actions: navigate: Open the MIDP; navigate: Open DEL-013 · Level_01 electrical layout

Lookups: get_information_delivery({"status":"superseded_revisions"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: does not say /AF-10\d is (an active|a confirmed)/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.8 — Prepare a coordination meeting agenda.

**Verdict: unsupported-handled** · 100 ms · mode direct

> **6 coordination findings, 6 not reviewed**  
> 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> - CL-042 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-042 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-043 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-043 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-044 · Design query · Electrical × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-044 · IfcCableCarrierSegment × IfcBeam · Structural intersection (opening status not verifiable) · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-045 · Design query · HVAC × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-045 · IfcDuctSegment × IfcWall · Structural intersection (opening status not verifiable) · affects ACT-106 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-046 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-046 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-047 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-047 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-108 (Advisory) · responsible: BIM coordinator (SuperDNA)
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02; highlight: Show CL-042 in the model (2 confirmed elements); highlight: Show CL-043 in the model (2 confirmed elements); highlight: Show CL-044 in the model (2 confirmed elements)

Lookups: get_coordination_findings({"limit":12}) 0 ms

Checks: ✓ must: no invented agenda: a draft from the builder, or says what it cannot do; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-DC · riverside-vtt · document-controller

### MA-DC.1 — Which documents are awaiting review?

**Verdict: correct** · 52 ms · mode direct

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

Checks: ✓ should: uses get_information_delivery; ✓ must: mentions /\b6 deliverables\b/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.2 — Which submissions are overdue?

**Verdict: correct** · 49 ms · mode direct

> **0 deliverables (late)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> Actions: navigate: Open the MIDP

Lookups: get_information_delivery({"status":"late"}) 0 ms

Checks: ✓ should: uses get_information_delivery; ✓ must: mentions /\b0 deliverables\b|no .*overdue|late/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.3 — Has the electrical model been accepted?

**Verdict: correct** · 64 ms · mode direct

> **DEL-025 · Submitted**  
> Electrical IFC model (whole building), accepted for installation. submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> - Progress: at risk
> - Due: 2026-12-08
> - Site need: 2026-12-15
> - Owner: Electrical BIM lead
> - Current review: no review recorded
> - ACC file: ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc V1 (WIP)
> - Needed by: ACT-125, ACT-105, ACT-118
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; 02_MIDP.csv (row 23)
> Actions: navigate: Open DEL-025 · Electrical IFC model (whole building), accepted f…; navigate: Open the MIDP; navigate: Open DEL-025 · Electrical IFC model (whole building), accepted f…

Lookups: search_project({"query":"Has the electrical model been accepted","kinds":["deliverable"],"limit":6}) 0 ms → get_information_delivery({"deliverable_id":"DEL-025"}) 0 ms

Checks: ✓ must: mentions /DEL-025|Electrical IFC model|ELE/; ✓ must: does not say /has been accepted/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.4 — Which documents have outstanding acknowledgements?

**Verdict: correct** · 49 ms · mode direct

> **2 deliverables (acknowledgement outstanding)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> - DEL-021 · DEL-021 · Level_02 electrical layout — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-12 · review P03: Pending approval · Electrical design lead · needed by ACT-105
> - DEL-022 · DEL-022 · Level_02 single-line diagram — Under review · progress: at risk · due 2026-12-05 · site need 2026-12-12 · review P02: Pending approval · Electrical design lead · needed by ACT-105
> Sources: 02_MIDP.csv (row 7); 02_MIDP.csv (row 8)
> Actions: navigate: Open the MIDP; navigate: Open DEL-021 · Level_02 electrical layout

Lookups: get_information_delivery({"status":"acknowledgement_outstanding"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ should: mentions /acknowledg/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.5 — What changed in the latest document version?

**Verdict: correct** · 48 ms · mode direct

> **0 model(s) behind ACC, 0 document(s) with a newer version not read**  
> Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.
>
> | Item | Processed | Latest in ACC | State / changes |
> |---|---|---|---|
> | 0_MEP_standardization_2024.pdf (knowledge) | V1 | V1 | current |
> | Materials_Office_Concrete_BuildingPermit.xlsx (knowledge) | V1 | V1 | current |
> | Original_01_Construction_Schedule.csv (knowledge) | V1 | V1 | current |
> | Original_02_MIDP.csv (knowledge) | V1 | V1 | current |
> | Original_03_Document_Review_Register.csv (knowledge) | V1 | V1 | current |
> | Original_04_Coordination_Issue_Register.csv (knowledge) | V1 | V1 | current |
> | Original_05_Procurement_Register.csv (knowledge) | V1 | V1 | current |
> | Original_06_Design_Input_Register.csv (knowledge) | V1 | V1 | current |
> | Original_07_Model_Audit_Register.csv (knowledge) | V1 | V1 | current |
> | Original_08_Modelling_Task_Register.csv (knowledge) | V1 | V1 | current |
> | Original_09_Activity_Prerequisite_Mapping.csv (knowledge) | V1 | V1 | current |
> | RIV-Communication-Matrix.csv (knowledge) | V1 | V1 | current |
> Sources: ACC inventory versions, processed document versions, rule runs, finding model revisions
> Actions: navigate: Open Models

Lookups: get_versions({"scope":"documents"}) 0 ms

Checks: ✓ should: uses get_versions; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.6 — Which documents are superseded?

**Verdict: correct** · 49 ms · mode direct

> **1 deliverable (superseded revisions)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> - DEL-013 · DEL-013 · Level_01 electrical layout — Authorised for intended use · progress: complete · due 2026-11-25 · site need 2026-12-15 · review P05: Approved · needed by ACT-103
> Sources: 02_MIDP.csv (row 4)
> Actions: navigate: Open the MIDP; navigate: Open DEL-013 · Level_01 electrical layout

Lookups: get_information_delivery({"status":"superseded_revisions"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ should: mentions /supersed|ARCHIVE|no .*superseded/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.7 — Who should review this submission?

**Verdict: correct** · 54 ms · mode direct

> **Information manager is responsible**  
> From the project's documented responsibilities (contacts only where established and permitted).
>
> | Record | Responsible | Basis | Person | Escalation |
> |---|---|---|---|---|
> | DEL-013 | Information manager | routing rule | Demo contact 20 (simulated contact) | Information manager |
> Sources: 02_MIDP.csv (row 4); communication rule (Missing deliverable)

Lookups: get_responsibilities({"record_id":"DEL-013"}) 0 ms

Checks: ✓ should: uses get_responsibilities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.8 — Draft a submission reminder.

**Verdict: correct** · 56 ms · mode direct

> **1 editable draft prepared (not sent)**  
> Open a draft to edit it. Nothing is sent from Project Intelligence.
> - DEL-013 · Submission reminder: Level_01 electrical layout (DEL-013) — To: Demo contact 20 <contact20@riverside.example> — Information manager · simulated contacts
> Sources: 02_MIDP.csv (row 4)
> Actions: open_draft: Open the submission draft for DEL-013

Lookups: prepare_draft({"record_id":"DEL-013","draft_type":"submission"}) 0 ms

Checks: ✓ should: uses prepare_draft; ✓ must: mentions /not sent|draft/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-DE · harbourview-clinic-equipment · design-engineer

### MA-DE.1 — What information am I waiting for?

**Verdict: correct** · 144 ms · mode direct

> **Waiting for 0 inputs**  
> From the Design Engineer workspace.
> Sources: workspace projection (readiness assessment, knowledge graph, registers) (as of 2026-12-08)
> Actions: navigate: Open My Workspace

Lookups: get_role_priorities({"view":"waiting_for_others","limit":10}) 0 ms

Checks: ✓ should: uses get_role_priorities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.2 — Which HVAC devices have missing electrical ratings?

**Verdict: correct** · 156 ms · mode direct

> **1 equipment gap against approved rules, 1 with conflicting or unusable values**  
> confirmedGaps = an APPROVED equipment rule fails; observations = a value is blank or unusable but no approved requirement makes it mandatory. 3 observation(s) are not gaps.
> - AHU-03: Electrical input power stated — Electrical input power: blank in HC-Electrical-Load-Schedule.csv; no column in HC-Mechanical-Equipment-Schedule.xlsx; blank in HC-Plant-Equipment-Schedule.pdf · RQ-b11d12fdbf: Every air handling unit in the equipment schedule shall state its manufacturer, design airflow and electrical input pow…
> - AHU-02: Airflow stated (insufficient evidence) — Airflow: the schedules disagree (1600 l/s in HC-Mechanical-Equipment-Schedule.xlsx vs 7200 m³/h in HC-Plant-Equipment-Schedule.pdf); neither is assumed
> - P 02: Current invalid (observation) — HC-Electrical-Load-Schedule.csv · row 6
> - AHU-02: Weight empty (observation) — HC-Mechanical-Equipment-Schedule.xlsx · sheet "Air Handling Units", row 7
> - P-02: Electrical input power empty (observation) — HC-Plant-Equipment-Schedule.pdf · page 2, line 2
> Sources: HC-Electrical-Load-Schedule.csv; HC-Mechanical-Equipment-Schedule.xlsx; HC-Plant-Equipment-Schedule.pdf
> Actions: navigate: Open Equipment

Lookups: get_equipment({"view":"gaps"}) 0 ms

Checks: ✓ should: uses get_equipment; ✓ must: mentions /AHU-03/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.3 — Can I complete the electrical design?

**Verdict: correct** · 77 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.4 — Is the equipment schedule consistent with the model?

**Verdict: correct** · 121 ms · mode direct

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

Checks: ✓ should: uses get_equipment; ✓ must: mentions /confirmed|unmatched|ambiguous|conflict/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.5 — What technical properties are available?

**Verdict: correct** · 124 ms · mode direct

> **18 technical properties in the equipment schedules**  
> How many schedule rows state each property (blank or unusable values are not stated values).
>
> | Property | Rows stating it | Blank / unusable | Schedules |
> |---|---|---|---|
> | description | 12 | 0 | HC-Electrical-Load-Schedule.csv, HC-Plant-Equipment-Schedule.pdf |
> | voltage | 12 | 0 | HC-Electrical-Load-Schedule.csv, HC-Plant-Equipment-Schedule.pdf |
> | electrical input power | 11 | 3 | HC-Electrical-Load-Schedule.csv, HC-Mechanical-Equipment-Schedule.xlsx, HC-Plant-Equipment-Schedule.pdf |
> | airflow | 10 | 0 | HC-Mechanical-Equipment-Schedule.xlsx, HC-Plant-Equipment-Schedule.pdf |
> | manufacturer | 9 | 0 | HC-Mechanical-Equipment-Schedule.xlsx |
> | phase | 7 | 0 | HC-Electrical-Load-Schedule.csv |
> | current | 6 | 1 | HC-Electrical-Load-Schedule.csv |
> | external static pressure | 5 | 0 | HC-Mechanical-Equipment-Schedule.xlsx |
> | motor output power | 5 | 0 | HC-Mechanical-Equipment-Schedule.xlsx |
> | weight | 4 | 1 | HC-Mechanical-Equipment-Schedule.xlsx |
> | water flow | 4 | 0 | HC-Mechanical-Equipment-Schedule.xlsx, HC-Plant-Equipment-Schedule.pdf |
> | location | 3 | 0 | HC-Mechanical-Equipment-Schedule.xlsx |
> Sources: HC-Electrical-Load-Schedule.csv; HC-Mechanical-Equipment-Schedule.xlsx; HC-Plant-Equipment-Schedule.pdf
> Actions: navigate: Open Equipment

Lookups: get_equipment({"view":"register"}) 0 ms

Checks: ✓ should: uses get_equipment; ✓ must: mentions /airflow|power|voltage/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.6 — Which requirements apply?

**Verdict: correct** · 77 ms · mode direct

> **3 requirements**  
> 3 current requirements from 1 document; 2 with an approved rule, 0 with a draft rule only, 1 with no rule. None is reviewed unless stated.
> - RQ-2af12bca95 · Equipment weight should be stated where known. — recommendation · HC-Equipment-Information-Requirements.docx · 1 Equipment schedules › 1 Equipment schedules › paragraph 3 · capability: not a requirement · no rule · review: unreviewed
> - RQ-93eecd8ada · Every pump in the equipment schedule shall state its design flow and pump head. — mandatory · HC-Equipment-Information-Requirements.docx · 1 Equipment schedules › 1 Equipment schedules › paragraph 2 · capability: after property mapping · rules: RL-002 v1 approved · review: unreviewed
> - RQ-b11d12fdbf · Every air handling unit in the equipment schedule shall state its manufacturer, design airflow and electrical input power. — mandatory · HC-Equipment-Information-Requirements.docx · 1 Equipment schedules › 1 Equipment schedules › paragraph 1 · capability: after property mapping · rules: RL-001 v1 approved · review: unreviewed
> Sources: HC-Equipment-Information-Requirements.docx (1 Equipment schedules › paragraph 3); HC-Equipment-Information-Requirements.docx (1 Equipment schedules › paragraph 2); HC-Equipment-Information-Requirements.docx (1 Equipment schedules › paragraph 1)
> Actions: navigate: Open Requirements; navigate: Open Requirements

Lookups: get_requirements({"text":"apply"}) 0 ms → get_requirements({}) 0 ms

Checks: ✓ should: uses get_requirements; ✓ must: mentions /\b3 requirements\b/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.7 — Which engineering dependencies remain unconfirmed?

**Verdict: correct** · 92 ms · mode direct

> **6 records: 0 simulated or synthetic, 6 from documents, models or computed**  
> Counts come from the stored records and engines; simulated / synthetic provenance means the value is demonstration data, not a project fact.
> - By provenance: IMPORTED_EVIDENCE: 4, COMPUTED_FINDING: 2
> - Relationships: documented: 14, imported: 2
> - Requirements: 3 current; 3 unreviewed
> - Equipment rows: 21
> KPIs: Records 6 · Simulated / synthetic 0 · Unconfirmed relationships 0 · Activities without model mapping 0 · Documents metadata only 3
> Sources: record provenance, knowledge graph, requirement and equipment stores, ACC inventory
> Actions: navigate: Open Data

Lookups: get_data_quality({}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.8 — Draft an information request.

**Verdict: correct** · 85 ms · mode direct

> **Nothing to draft yet**  
> Say what the draft is about (a record, or ask about one first).
> Missing — known: No record is in focus in this conversation. · missing: The record the draft is about. · checked: The conversation state and the screen selection. · needed: Ask about a record first, or name it.

Lookups: prepare_draft({"record_id":"RQ-2af12bca95","draft_type":"information"}) FAILED 0 ms

Checks: ✓ must: a draft or says what it needs; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-MO · harbourview-clinic-requirements · bim-modeller

### MA-MO.1 — What should I work on today?

**Verdict: correct** · 94 ms · mode direct

> **Your priorities (BIM Modeller)**  
> No project role is mapped to this perspective, so this is the project-wide view.
> - VF-RL-002-STR · Structural columns must be classified using Uniclass 2015 — Open
> - VF-RL-004-ARC · Fire-rated doors must have Pset_DoorCommon.FireRating recorded — Open
> - VF-RL-006-ARC · All rooms must have a room number — Open
> - VF-RL-007-MEP · Mechanical equipment (air handling units and pumps) must have manufacturer information — Open
> KPIs: Assigned modelling tasks 0 · Model corrections 0 · Waiting for information 0 · Unassigned model findings 4 · Tasks ready to proceed 0
> Sources: workspace projection (readiness assessment, knowledge graph, registers) (as of 2026-12-08)
> Actions: navigate: Open My Workspace

Lookups: get_role_priorities({"view":"priorities","limit":10}) 0 ms

Checks: ✓ should: uses get_role_priorities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.2 — Which elements have failed approved rules?

**Verdict: correct** · 84 ms · mode direct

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

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /\b8 failing\b|RL-0\d\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.3 — Why did this element fail?

**Verdict: correct** · 65 ms · mode direct

> **2 elements fail RL-002**  
> Structural columns must be classified using Uniclass 2015 (rule v1, approved; run RUN-mxe77hwa-c81797). Requirement: All structural columns must have a material classification using Uniclass 2015. (HC-BIM-Requirements.docx · 2 Model information requirements › paragraph 5).
>
> | Model | Element | Class | Expected | Actual / reason |
> |---|---|---|---|---|
> | STR | C2 | IfcColumn | classification has a classification reference Uniclass 2015 | no classification reference (a material name "C32/40 concrete" is not a classification) |
> | STR | C4 | IfcColumn | classification has a classification reference Uniclass 2015 | OmniClass 23-13 35 11 |
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs; HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5)
> Actions: select_element: Select C2 in the model; select_element: Select C4 in the model

Lookups: get_validation_results({"view":"failed_elements","rule_id":"RL-002"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /classification|reason|fail|which/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.4 — What property is missing?

**Verdict: correct** · 85 ms · mode direct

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

Checks: ✓ must: answered from a lookup; ✓ must: mentions /Uniclass|FireRating|classification|propert/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.5 — Show me the affected elements.

**Verdict: correct** · 65 ms · mode direct

> **2 elements fail RL-002**  
> Structural columns must be classified using Uniclass 2015 (rule v1, approved; run RUN-mxe77hwa-c81797). Requirement: All structural columns must have a material classification using Uniclass 2015. (HC-BIM-Requirements.docx · 2 Model information requirements › paragraph 5).
>
> | Model | Element | Class | Expected | Actual / reason |
> |---|---|---|---|---|
> | STR | C2 | IfcColumn | classification has a classification reference Uniclass 2015 | no classification reference (a material name "C32/40 concrete" is not a classification) |
> | STR | C4 | IfcColumn | classification has a classification reference Uniclass 2015 | OmniClass 23-13 35 11 |
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs; HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5)
> Actions: select_element: Select C2 in the model; select_element: Select C4 in the model

Lookups: get_validation_results({"view":"failed_elements","rule_id":"RL-002"}) 0 ms

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /Ifc[A-Z]/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.6 — Which coordination findings require review?

**Verdict: correct** · 141 ms · mode direct

> **0 coordination findings**  
> geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.

Lookups: get_coordination_findings({"review_state":"unreviewed","limit":12}) 0 ms

Checks: ✓ should: uses get_coordination_findings; ✓ must: mentions /\b0 coordination findings\b/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.7 — Which findings are no longer applicable?

**Verdict: correct** · 109 ms · mode direct

> **0 coordination findings**  
> geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.

Lookups: get_coordination_findings({"limit":12}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.8 — What documented correction information is available?

**Verdict: correct** · 53 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## EX-1 · harbourview-clinic-equipment · design-engineer

### EX-1.1 — Which HVAC devices have missing electrical ratings?

**Verdict: correct** · 169 ms · mode direct

> **1 equipment gap against approved rules, 1 with conflicting or unusable values**  
> confirmedGaps = an APPROVED equipment rule fails; observations = a value is blank or unusable but no approved requirement makes it mandatory. 3 observation(s) are not gaps.
> - AHU-03: Electrical input power stated — Electrical input power: blank in HC-Electrical-Load-Schedule.csv; no column in HC-Mechanical-Equipment-Schedule.xlsx; blank in HC-Plant-Equipment-Schedule.pdf · RQ-b11d12fdbf: Every air handling unit in the equipment schedule shall state its manufacturer, design airflow and electrical input pow…
> - AHU-02: Airflow stated (insufficient evidence) — Airflow: the schedules disagree (1600 l/s in HC-Mechanical-Equipment-Schedule.xlsx vs 7200 m³/h in HC-Plant-Equipment-Schedule.pdf); neither is assumed
> - P 02: Current invalid (observation) — HC-Electrical-Load-Schedule.csv · row 6
> - AHU-02: Weight empty (observation) — HC-Mechanical-Equipment-Schedule.xlsx · sheet "Air Handling Units", row 7
> - P-02: Electrical input power empty (observation) — HC-Plant-Equipment-Schedule.pdf · page 2, line 2
> Sources: HC-Electrical-Load-Schedule.csv; HC-Mechanical-Equipment-Schedule.xlsx; HC-Plant-Equipment-Schedule.pdf
> Actions: navigate: Open Equipment

Lookups: get_equipment({"view":"gaps"}) 0 ms

Checks: ✓ should: uses get_equipment; ✓ must: mentions /AHU-03/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-1.2 — Are any of them on Level 2?

**Verdict: correct** · 74 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ must: does not say /AHU-03 is on Level 2/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-1.3 — Do we have those values in the IFC model?

**Verdict: correct** · 76 ms · mode direct

> **11 elements**  
> Counted in MEP V1 from the model index, which lists elements WITH geometry only (models[].elements - models[].withGeometry elements have no shape and are not in these counts). 0 in confirmed activity mappings.
>
> | Group | Elements | With geometry | Mapped |
> |---|---|---|---|
> | IfcUnitaryEquipment | 6 | 6 | 0 |
> | IfcPump | 3 | 3 | 0 |
> | IfcFan | 1 | 1 | 0 |
> | IfcElectricDistributionBoard | 1 | 1 | 0 |
> Sources: MEP model (ACC V1)
> Actions: navigate: Open Models

Lookups: query_model({"group_by":"class"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-1.4 — Which electrical activities could depend on this information?

**Verdict: correct** · 99 ms · mode direct

> **Not found in this project**  
> No record RQ-b11d12fdbf in this project.
> Missing — known:  · missing: No record RQ-b11d12fdbf in this project. · checked: trace_dependencies · needed: Rephrase with the record, document or equipment name.
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles
> Actions: navigate: Open RQ-b11d12fdbf · Every air handling unit in the equipment schedule…; navigate: Open VF-RL-001-Equipment schedules · Air handling units state manufacturer, design air…

Lookups: search_project({"query":"Which electrical activities could depend on this information","limit":6}) 0 ms → trace_dependencies({"record_id":"RQ-b11d12fdbf","direction":"upstream","depth":3}) FAILED 0 ms

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-1.5 — Who should provide the missing values?

**Verdict: correct** · 87 ms · mode direct

> **No responsibility found for this question**  
> 
> Missing — known: No record is in focus. · missing: The responsibility the question is about. · checked: search_project · needed: Name the record or select it on screen.
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles

Lookups: search_project({"query":"Who should provide the missing values","limit":6}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /not established|responsib|author/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-1.6 — Draft an email to them.

**Verdict: correct** · 75 ms · mode direct

> **Nothing to draft yet**  
> Say what the draft is about (a record, or ask about one first).
> Missing — known: No record is in focus in this conversation. · missing: The record the draft is about. · checked: The conversation state and the screen selection. · needed: Ask about a record first, or name it.

Lookups: none

Checks: ✓ must: a draft or says what it needs; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## EX-2 · harbourview-clinic-requirements · bim-manager

### EX-2.1 — Which structural requirements are failing?

**Verdict: correct** · 73 ms · mode direct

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

Checks: ✓ should: uses get_validation_results or get_requirements; ✓ must: mentions /RL-002|Uniclass|column/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-2.2 — Show me the most relevant failed elements.

**Verdict: correct** · 68 ms · mode direct

> **2 elements fail RL-002**  
> Structural columns must be classified using Uniclass 2015 (rule v1, approved; run RUN-mxe77hwa-c81797). Requirement: All structural columns must have a material classification using Uniclass 2015. (HC-BIM-Requirements.docx · 2 Model information requirements › paragraph 5).
>
> | Model | Element | Class | Expected | Actual / reason |
> |---|---|---|---|---|
> | STR | C2 | IfcColumn | classification has a classification reference Uniclass 2015 | no classification reference (a material name "C32/40 concrete" is not a classification) |
> | STR | C4 | IfcColumn | classification has a classification reference Uniclass 2015 | OmniClass 23-13 35 11 |
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs; HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5)
> Actions: select_element: Select C2 in the model; select_element: Select C4 in the model

Lookups: get_validation_results({"view":"failed_elements","rule_id":"RL-002"}) 0 ms

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /IfcColumn|C2/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-2.3 — Why did they fail?

**Verdict: correct** · 80 ms · mode direct

> **2 elements fail RL-002**  
> Structural columns must be classified using Uniclass 2015 (rule v1, approved; run RUN-mxe77hwa-c81797). Requirement: All structural columns must have a material classification using Uniclass 2015. (HC-BIM-Requirements.docx · 2 Model information requirements › paragraph 5).
>
> | Model | Element | Class | Expected | Actual / reason |
> |---|---|---|---|---|
> | STR | C2 | IfcColumn | classification has a classification reference Uniclass 2015 | no classification reference (a material name "C32/40 concrete" is not a classification) |
> | STR | C4 | IfcColumn | classification has a classification reference Uniclass 2015 | OmniClass 23-13 35 11 |
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs; HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5)
> Actions: select_element: Select C2 in the model; select_element: Select C4 in the model

Lookups: get_validation_results({"view":"failed_elements","rule_id":"RL-002"}) 0 ms

Checks: ✓ must: mentions /classification|Uniclass/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-2.4 — Is this based on an approved rule?

**Verdict: correct** · 83 ms · mode direct

> **6 approved rules: 8 failing elements**  
> 9 rules in total; only approved rules' authoritative runs are results (6 with results). Draft rules have no result.
>
> | Rule | Title | State | Applicable | Passed | Failed | Insufficient |
> |---|---|---|---|---|---|---|
> | RL-002 | Structural columns must be classified using Uniclass 2015 | current result | 4 | 2 | 2 | 0 |
> KPIs: Approved rules 6 · Failing elements 8 · Insufficient evidence 1 · Stale results 0
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs
> Actions: navigate: Open Validation Results

Lookups: get_validation_results({"view":"summary","rule_id":"RL-002"}) 0 ms

Checks: ✓ must: mentions /approved/i; ✓ must: mentions /RL-002/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-2.5 — Which model version was checked?

**Verdict: correct** · 87 ms · mode direct

> **0 model(s) behind ACC, 0 document(s) with a newer version not read**  
> Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.
>
> | Item | Processed | Latest in ACC | State / changes |
> |---|---|---|---|
> | ARC model | V1 | V1 | current |
> | STR model | V1 | V1 | current |
> | MEP model | V2 | V2 | current |
> Sources: ACC inventory versions, processed document versions, rule runs, finding model revisions; ACC inventory versions, processed document versions, rule runs, finding model revisions
> Actions: navigate: Open Models; navigate: Open Models

Lookups: get_versions({"scope":"models","name":"checked"}) 0 ms → get_versions({"scope":"models"}) 0 ms

Checks: ✓ must: mentions /V\d|version \d|v\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-2.6 — Has the model changed since that validation?

**Verdict: correct** · 59 ms · mode direct

> **0 model(s) behind ACC, 0 document(s) with a newer version not read**  
> Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.
>
> | Item | Processed | Latest in ACC | State / changes |
> |---|---|---|---|
> | ARC model | V1 | V1 | current |
> | STR model | V1 | V1 | current |
> | MEP model | V2 | V2 | current |
> Sources: ACC inventory versions, processed document versions, rule runs, finding model revisions
> Actions: navigate: Open Models

Lookups: get_versions({"scope":"models"}) 0 ms

Checks: ✓ should: uses get_versions or get_validation_results; ✓ must: mentions /current|stale|not changed|no newer|\b0 model/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## EX-3 · riverside-vtt · bim-manager

### EX-3.1 — Is the electrical model ready for acceptance?

**Verdict: correct** · 80 ms · mode direct

> **4 activities blocked (2026-12-12 – 2027-01-22)**  
> Readiness assessment as of 2026-12-12: 25 activities in the window; 13 ready, 6 at risk, 4 blocked, 2 with insufficient evidence.
> - ACT-125 · Basement main switchboard and distribution boards — starts 2026-12-15 · 2 blocking, 1 at risk · Electrical package manager · next: Confirm expedited delivery or a recovery plan for PO-106 with Procurement lead.
> - ACT-105 · Level_02 electrical installation (distribution boards and lighting) — starts 2026-12-16 · 6 blocking, 3 at risk · Electrical package manager · next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.
> - ACT-115 · Level_03 ventilation ductwork — starts 2027-01-06 · 1 blocking, 2 at risk · Mechanical package manager · next: Confirm expedited delivery or a recovery plan for PO-104 with Procurement lead.
> - ACT-118 · Level_04 electrical first fix — starts 2027-01-12 · 1 blocking, 0 at risk · Electrical package manager · next: Agree a delivery date for DEL-025 with Electrical BIM lead.
> KPIs: Activities 25 · Ready 13 · At risk 6 · Blocked 4
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12)
> Actions: navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…; navigate: Open the look-ahead; navigate: Open ACT-125 · Basement main switchboard and distribution boards; navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…

Lookups: search_project({"query":"Is the electrical model ready for acceptance","kinds":["activity"],"limit":6}) 0 ms → get_readiness({"status":"BLOCKED","limit":15}) 0 ms

Checks: ✓ must: mentions /DEL-025|ELE|Electrical/; ✓ must: does not say /\bis ready for acceptance\b/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-3.2 — Which requirements are still outstanding?

**Verdict: correct** · 45 ms · mode direct

> **No requirements in this project**  
> This project has no requirement documents processed by Requirement Intelligence.
> Missing — known: No requirement document has been processed. · missing: Requirement statements. · checked: Requirement Intelligence · needed: Process the requirement documents in Requirements.
> Actions: navigate: Open Requirements; navigate: Open Requirements

Lookups: get_requirements({"text":"still outstanding"}) 0 ms → get_requirements({}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-3.3 — What about coordination?

**Verdict: correct** · 104 ms · mode direct

> **6 coordination findings, 6 not reviewed**  
> 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> - CL-042 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-042 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-043 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-043 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-105 (Mandatory, blocking) · responsible: BIM coordinator (SuperDNA)
> - CL-044 · Design query · Electrical × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-044 · IfcCableCarrierSegment × IfcBeam · Structural intersection (opening status not verifiable) · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-045 · Design query · HVAC × Structural · Level_02 — geometry: Computed intersection · review: Computed – unreviewed · Level_02 · CL-045 · IfcDuctSegment × IfcWall · Structural intersection (opening status not verifiable) · affects ACT-106 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-046 · Hard clash · Electrical × HVAC · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-046 · IfcCableCarrierSegment × IfcDuctSegment · Verified geometric intersection · affects ACT-105 (Advisory) · responsible: BIM coordinator (SuperDNA)
> - CL-047 · Hard clash · Electrical × HVAC (piping) · Level_02 — geometry: Computed intersection (geometry verified) · review: Computed – unreviewed · Level_02 · CL-047 · IfcCableCarrierSegment × IfcPipeSegment · Verified geometric intersection · affects ACT-108 (Advisory) · responsible: BIM coordinator (SuperDNA)
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02; highlight: Show CL-042 in the model (2 confirmed elements); highlight: Show CL-043 in the model (2 confirmed elements); highlight: Show CL-044 in the model (2 confirmed elements)

Lookups: get_coordination_findings({"limit":12}) 0 ms

Checks: ✓ should: uses get_coordination_findings; ✓ must: mentions /CL-04\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-3.4 — Who needs to review those findings?

**Verdict: correct** · 125 ms · mode direct

> **BIM coordinator (SuperDNA) is responsible**  
> From the project's documented responsibilities (contacts only where established and permitted).
>
> | Record | Responsible | Basis | Person | Escalation |
> |---|---|---|---|---|
> | CL-042 | BIM coordinator (SuperDNA) | documented | Demo contact 03 (simulated contact) | BIM manager |
> | CL-043 | BIM coordinator (SuperDNA) | documented | Demo contact 03 (simulated contact) | BIM manager |
> | CL-044 | BIM coordinator (SuperDNA) | documented | Demo contact 03 (simulated contact) | BIM manager |
> | CL-045 | BIM coordinator (SuperDNA) | register field | Demo contact 03 (simulated contact) | BIM manager |
> | CL-046 | BIM coordinator (SuperDNA) | register field | Demo contact 03 (simulated contact) | BIM manager |
> | CL-047 | BIM coordinator (SuperDNA) | register field | Demo contact 03 (simulated contact) | BIM manager |
> Sources: 04_Coordination_Issue_Register.csv (row 2); RIV-Responsibility-Matrix.csv (CSV, row 7); 04_Coordination_Issue_Register.csv (row 3); RIV-Responsibility-Matrix.csv (CSV, row 7); 04_Coordination_Issue_Register.csv (row 4); RIV-Responsibility-Matrix.csv (CSV, row 8); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (CL-045 › Owner)

Lookups: get_responsibilities({"record_id":"CL-042"}) 0 ms → get_responsibilities({"record_id":"CL-043"}) 0 ms → get_responsibilities({"record_id":"CL-044"}) 0 ms → get_responsibilities({"record_id":"CL-045"}) 0 ms → get_responsibilities({"record_id":"CL-046"}) 0 ms → get_responsibilities({"record_id":"CL-047"}) 0 ms

Checks: ✓ should: uses get_responsibilities; ✓ must: mentions /coordinator/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-3.5 — What does the BEP say about acceptance?

**Verdict: correct** · 52 ms · mode direct

> **50 passages partly match “bep acceptance”**  
> No passage contains every word of "bep acceptance"; these contain the most of them (acceptance). Treat them as partial matches. Showing the first 8 of 50; ask "show more" for the rest.
> - Original_02_MIDP.csv V1 · CSV, row 11 — Deliverable ID: DEL-025; Deliverable: Level 2 electrical model (accepted delivery); Discipline: Electrical; Type: Model; Intended use: Coordination and installation; Contractual due date: 2026-12-08; Site need date: 2026-12-15; Acceptance status: Not submitted; Responsible team: Electrical BIM team; Responsible owner …
> - TIDP-Fire_Protection.csv V1 · CSV, row 2 — Deliverable ID: DEL-023; Deliverable: Level 2 sprinkler layout; Discipline: Fire Protection; Type: Drawing; Document number: FP-L02-001; Required revision: P03; Intended use: Construction; Contractual due date: 2026-11-28; Site need date: 2026-12-16; Acceptance status: Accepted; Accepted on: 2026-12-02; Accepted by (r…
> - Original_02_MIDP.csv V1 · CSV, row 14 — Deliverable ID: DEL-028; Deliverable: Level 2 reflected ceiling plan; Discipline: Architecture; Type: Drawing; Document number: ARK-L02-020; Required revision: P02; Intended use: Construction; Contractual due date: 2026-12-04; Site need date: 2026-12-20; Acceptance status: Accepted; Accepted on: 2026-12-08; Accepted b…
> - TIDP-Architecture.csv V1 · CSV, row 5 — Deliverable ID: DEL-028; Deliverable: Level 2 reflected ceiling plan; Discipline: Architecture; Type: Drawing; Document number: ARK-L02-020; Required revision: P02; Intended use: Construction; Contractual due date: 2026-12-04; Site need date: 2026-12-20; Acceptance status: Accepted; Accepted on: 2026-12-08; Accepted b…
> - Original_02_MIDP.csv V1 · CSV, row 13 — Deliverable ID: DEL-027; Deliverable: Level 2 HVAC layout; Discipline: HVAC; Type: Drawing; Document number: HVAC-L02-001; Required revision: P03; Intended use: Construction; Contractual due date: 2026-12-05; Site need date: 2026-12-17; Acceptance status: Submitted; Responsible team: Mechanical (HVAC); Responsible own…
> - TIDP-HVAC.csv V1 · CSV, row 3 — Deliverable ID: DEL-027; Deliverable: Level 2 HVAC layout; Discipline: HVAC; Type: Drawing; Document number: HVAC-L02-001; Required revision: P03; Intended use: Construction; Contractual due date: 2026-12-05; Site need date: 2026-12-17; Acceptance status: Submitted; Responsible team: Mechanical (HVAC); Responsible own…
> - Original_02_MIDP.csv V1 · CSV, row 28 — Deliverable ID: DEL-072; Deliverable: Architecture BIM specification; Discipline: Architecture; Type: Specification; Intended use: Construction; Contractual due date: 2026-11-15; Site need date: 2026-12-14; Acceptance status: Unknown; Responsible team: Architecture; Responsible owner (role): BIM manager; Expected ACC …
> - TIDP-Architecture.csv V1 · CSV, row 10 — Deliverable ID: DEL-072; Deliverable: Architecture BIM specification; Discipline: Architecture; Type: Specification; Intended use: Construction; Contractual due date: 2026-11-15; Site need date: 2026-12-14; Acceptance status: Unknown; Responsible team: Architecture; Responsible owner (role): BIM manager; Expected ACC …
> Sources: Original_02_MIDP.csv (CSV, row 11); TIDP-Fire_Protection.csv (CSV, row 2); Original_02_MIDP.csv (CSV, row 14); TIDP-Architecture.csv (CSV, row 5); Original_02_MIDP.csv (CSV, row 13); TIDP-HVAC.csv (CSV, row 3); Original_02_MIDP.csv (CSV, row 28); TIDP-Architecture.csv (CSV, row 10)
> Actions: open_document: Open Original_02_MIDP.csv in ACC; open_document: Open TIDP-Fire_Protection.csv in ACC

Lookups: search_documents({"view":"search","query":"bep acceptance"}) 0 ms

Checks: ✓ should: uses search_documents or get_document; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-3.6 — Summarise the actions required.

**Verdict: correct** · 44 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered
