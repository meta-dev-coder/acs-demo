# Transcripts — mandatory-direct

Each turn: the question, the answer as the panel shows it (headline, summary, items / table rows, truncated), the lookups (tool, input, time) and the deterministic checks with their result.

## MA-PM · riverside-vtt · project-manager

### MA-PM.1 — What construction work can start next week?

**Verdict: correct** · 399 ms · mode direct

> **6 activities pass every configured check (can start, subject to site checks) (2026-12-12 – 2026-12-18)**  
> Readiness assessment as of 2026-12-12: 10 activities in the window; 6 ready, 2 at risk, 2 blocked, 0 with insufficient evidence.
> KPIs: Activities 10 · Ready 6 · At risk 2 · Blocked 2
> Sources: readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12)
> Actions: navigate: Open the look-ahead; navigate: Open ACT-101 · Level_01 internal partition walls; navigate: Open ACT-102 · Level_01 domestic water and drainage pipework; navigate: Open ACT-104 · Level_02 cable trays and suspension rails

Lookups: get_readiness({"status":"PASSES","limit":15}) 0 ms

Checks: ✓ should: uses get_readiness; ✓ must: mentions /ACT-10[1-4]/; ✓ must: does not say /"headline":"\d+ activit(y|ies) blocked/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.2 — Which activities require intervention?

**Verdict: correct** · 464 ms · mode direct

> **12 activities need intervention (2026-12-12 – 2027-01-22)**  
> Readiness assessment as of 2026-12-12: 25 activities in the window; 13 ready, 6 at risk, 4 blocked, 2 with insufficient evidence.
> KPIs: Activities 25 · Ready 13 · At risk 6 · Blocked 4
> Sources: readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12)
> Actions: navigate: Open the look-ahead; navigate: Open ACT-125 · Basement main switchboard and distribution boards; navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…; navigate: Open ACT-108 · Level_02 domestic water and drainage pipework

Lookups: get_readiness({"status":"NEEDS_INTERVENTION","limit":15}) 0 ms

Checks: ✓ should: uses get_readiness; ✓ must: mentions /\b12 activities\b/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.3 — Why is Level 2 electrical installation blocked?

**Verdict: correct** · 920 ms · mode direct

> **ACT-105 is blocked**  
> 6 mandatory prerequisites are outstanding without a credible recovery before 2026-12-16. 3 more at risk.
> - Activity: ACT-105 · Level_02 electrical installation (distribution boards and lighting)
> - Planned: 2026-12-16 → 2026-12-20
> - Owner: Electrical package manager
> - Assessment date: 2026-12-12
> - Outstanding: 6 blocking, 3 at risk or unknown
> - Potential impact: ACT-110 (no delay is calculated)
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12); 03_Document_Review_Register.csv (row 7); 03_Document_Review_Register.csv (row 8); 02_MIDP.csv (row 23); 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4)
> Actions: navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…; open_draft: Draft recovery request; show_elements: Show CL-042 on the model (2 elements); show_elements: Show CL-043 on the model (2 elements)

Lookups: search_project({"query":"Why is Level 2 electrical installation blocked","kinds":["activity"],"limit":6}) 0 ms → investigate_activity({"activity_id":"ACT-105"}) 0 ms

Checks: ✓ should: uses investigate_activity; ✓ must: mentions /ACT-105/; ✓ must: does not say /\bis a confirmed clash\b/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.4 — Which outstanding deliverables affect construction?

**Verdict: correct** · 496 ms · mode direct

> **8 deliverables**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> Sources: 02_MIDP.csv (row 7); 02_MIDP.csv (row 8); 02_MIDP.csv (row 23); 02_MIDP.csv (row 24); 02_MIDP.csv (row 10); 02_MIDP.csv (row 13); 02_MIDP.csv (row 18); 02_MIDP.csv (row 27)
> Actions: navigate: Open the MIDP; navigate: Open DEL-021 · Level_02 electrical layout

Lookups: get_information_delivery({"status":"all","affects_activities":true}) 0 ms

Checks: ✓ should: uses get_information_delivery or get_readiness; ✓ must: mentions /DEL-0\d\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.5 — What is the impact of late panel delivery?

**Verdict: correct** · 515 ms · mode direct

> **4 activities blocked (2026-12-12 – 2027-01-22)**  
> Readiness assessment as of 2026-12-12: 25 activities in the window; 13 ready, 6 at risk, 4 blocked, 2 with insufficient evidence.
> KPIs: Activities 25 · Ready 13 · At risk 6 · Blocked 4
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12)
> Actions: navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…; navigate: Open ACT-125 · Basement main switchboard and distribution boards; navigate: Open the look-ahead; navigate: Open ACT-115 · Level_03 ventilation ductwork

Lookups: search_project({"query":"What is the impact of late panel delivery","kinds":["activity"],"limit":6}) 0 ms → get_readiness({"status":"BLOCKED","limit":15}) 0 ms

Checks: ✓ must: mentions /PO-10\d/; ✓ must: mentions /ACT-1\d\d/; ✓ must: does not say /delay of \d+ days/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.6 — Which teams need to coordinate?

**Verdict: correct** · 645 ms · mode direct

> **6 coordination findings, 6 not reviewed**  
> 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: show_elements: Show CL-042 on the model (2 elements); show_elements: Show CL-043 on the model (2 elements); show_elements: Show CL-044 on the model (2 elements); navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02

Lookups: get_coordination_findings({"limit":12}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /Electrical|HVAC|Mechanical/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.7 — What should I prioritise?

**Verdict: correct** · 389 ms · mode direct

> **Your priorities (Project Manager)**  
> From the Project Manager workspace.
> KPIs: Upcoming activities 25 · Activities needing intervention 12 · Blocked activities 4 · Activities at risk 6 · Insufficient evidence 2
> Sources: workspace projection (readiness assessment, knowledge graph, registers) (as of 2026-12-12)
> Actions: navigate: Open My Workspace

Lookups: get_role_priorities({"view":"priorities","limit":10}) 0 ms

Checks: ✓ should: uses get_role_priorities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-PM.8 — Draft a recovery request.

**Verdict: correct** · 517 ms · mode direct

> **1 editable draft prepared (not sent)**  
> Open a draft to edit it. Nothing is sent from Project Intelligence.
> - DEL-025 · Recovery request: Electrical IFC model (whole building), accepted for installation (DEL-025) — To: Demo contact 08 <contact08@riverside.example> — Electrical BIM lead · CC: Electrical design lead; Electrical package manager · simulated contacts
> Sources: 02_MIDP.csv (row 23)
> Actions: open_draft: Open the recovery draft for DEL-025

Lookups: prepare_draft({"record_id":"DEL-025","draft_type":"recovery"}) 0 ms

Checks: ✓ should: uses prepare_draft; ✓ must: mentions /not sent|draft/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-BM · harbourview-clinic-requirements · bim-manager

### MA-BM.1 — Which models have unresolved quality findings?

**Verdict: correct** · 469 ms · mode direct

> **2 model findings (STR 1, ARC 2, MEP 1)**  
> unresolved = not cleared and not superseded by a later reconciliation; a superseded finding is not an active defect; a stale finding was made on an earlier model version.
> - VF-RL-003-MEP · MEP V2 · Electrical panels must have a unique asset identifier in the format EL-NNNN: 0 of 4 applicable elements fail — Cleared · 0 of 4 failing · Not established
> - VF-RL-008-MEP · MEP V2 · Air handling unit motor power at least 1 kW and stated with unit: 0 of 3 applicable elements fail — Cleared · 0 of 3 failing · Not established
> Sources: HC-BIM-Requirements.docx; HC-BIM-Requirements.docx
> Actions: navigate: Open Model Findings; navigate: Open VF-RL-003-MEP · Electrical panels must have a unique asset identi…

Lookups: get_model_findings({"status":"cleared"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /STR|MEP|ARC/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.2 — Which approved requirements are failing?

**Verdict: correct** · 378 ms · mode direct

> **6 approved rules: 8 failing elements**  
> 9 rules in total; only approved rules' authoritative runs are results (6 with results). Draft rules have no result.
> KPIs: Approved rules 6 · Failing elements 8 · Insufficient evidence 1 · Stale results 0
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs
> Actions: navigate: Open Validation Results

Lookups: get_validation_results({"view":"summary","failing_only":true}) 0 ms

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /RL-002/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.3 — Which validation results are stale?

**Verdict: correct** · 441 ms · mode direct

> **0 stale results**  
> Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.
> Sources: ACC inventory versions, processed document versions, rule runs, finding model revisions
> Actions: navigate: Open Models

Lookups: get_versions({"scope":"stale_results"}) 0 ms

Checks: ✓ should: uses get_versions or get_validation_results; ✓ must: mentions /\b0 stale|no stale|"stale":0/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.4 — Which requirements require manual review?

**Verdict: correct** · 506 ms · mode direct

> **3 requirements needing manual review or other capability**  
> 14 current requirements from 2 documents; 6 with an approved rule, 3 with a draft rule only, 5 with no rule. None is reviewed unless stated.
> Sources: HC-BIM-Requirements.docx (3 Other requirements › paragraph 1); HC-Fire-Strategy-Requirements.xlsx (worksheet "Requirements", row 3); HC-BIM-Requirements.docx (3 Other requirements › paragraph 2)
> Actions: navigate: Open Requirements

Lookups: get_requirements({"coverage":"manual_or_unsupported","text":"require review"}) 0 ms → get_requirements({"coverage":"manual_or_unsupported"}) 0 ms

Checks: ✓ should: uses get_requirements; ✓ must: mentions /manual/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.5 — Why did this rule fail?

**Verdict: correct** · 397 ms · mode direct

> **6 approved rules: 8 failing elements**  
> 9 rules in total; only approved rules' authoritative runs are results (6 with results). Draft rules have no result.
> KPIs: Approved rules 6 · Failing elements 8 · Insufficient evidence 1 · Stale results 0
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs
> Actions: navigate: Open Validation Results

Lookups: get_validation_results({"view":"summary","failing_only":true}) 0 ms

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /classification|Uniclass|missing|fail/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.6 — Show me the affected elements.

**Verdict: correct** · 403 ms · mode direct

> **2 elements fail RL-002**  
> Structural columns must be classified using Uniclass 2015 (rule v1, approved; run RUN-mxe77hwa-c81797). Requirement: All structural columns must have a material classification using Uniclass 2015. (HC-BIM-Requirements.docx · 2 Model information requirements › paragraph 5).
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs; HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5)
> Actions: show_elements: Show the 2 failing element(s) on the model; select_element: Select C2 in the model; select_element: Select C4 in the model

Lookups: get_validation_results({"view":"failed_elements","rule_id":"RL-002"}) 0 ms

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /IfcColumn|IfcDoor|IfcFlowTerminal|C2/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.7 — Is the electrical model ready for acceptance?

**Verdict: correct** · 431 ms · mode direct

> **0 activities (electrical) blocked (2026-12-08 – 2027-01-18)**  
> Readiness assessment as of 2026-12-08: 0 activities in the window; 0 ready, 0 at risk, 0 blocked, 0 with insufficient evidence.
> KPIs: Activities 0 · Ready 0 · At risk 0 · Blocked 0
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; readiness assessment (rule set harbourview-clinic-requirements-default v0) (as of 2026-12-08)
> Actions: navigate: Open the look-ahead

Lookups: search_project({"query":"Is the electrical model ready for acceptance","kinds":["activity"],"limit":6}) 0 ms → get_readiness({"status":"BLOCKED","limit":15,"discipline":"electrical"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ should: does not say /\b(yes|ready for acceptance)\b(?![^"]{0,40}not)/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BM.8 — What evidence is missing?

**Verdict: correct** · 401 ms · mode direct

> **No evidence found for this question**  
> 
> Missing — known: No record is in focus. · missing: The evidence the question is about. · checked: get_record_evidence · needed: Name the record or select it on screen.

Lookups: get_record_evidence({"record_id":"RL-002"}) FAILED 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /insufficient|missing|not stated/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-IM · riverside-vtt · information-manager

### MA-IM.1 — Which information exchanges are overdue?

**Verdict: correct** · 444 ms · mode direct

> **0 deliverables (late)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> Actions: navigate: Open the MIDP

Lookups: get_information_delivery({"status":"late"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /overdue|late|DI-0\d\d|no .*overdue|\b0 deliverables\b/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.2 — Who provides this information?

**Verdict: partial** · 698 ms · mode direct

> **Which one do you mean?**  
> Several records match.
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles
> Actions: navigate: Open DI-001 · HVAC device electrical input power (HVAC 1100 dev…; navigate: Open DI-002 · Electrical load calculation; navigate: Open DI-003 · Electrical equipment selection (distribution boar…

Lookups: search_project({"query":"Who provides this information","limit":6}) 0 ms

Checks: ✗ should: uses get_responsibilities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.3 — Who receives it?

**Verdict: partial** · 397 ms · mode direct

> **No responsibility found for this question**  
> 
> Missing — known: No record is in focus. · missing: The responsibility the question is about. · checked: search_project · needed: Name the record or select it on screen.
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles

Lookups: search_project({"query":"Who receives it","limit":6}) 0 ms

Checks: ✗ should: uses get_responsibilities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.4 — Which teams are waiting for information?

**Verdict: correct** · 412 ms · mode direct

> **Waiting for 0 inputs**  
> From the Information Manager workspace.
> Sources: workspace projection (readiness assessment, knowledge graph, registers) (as of 2026-12-12)
> Actions: navigate: Open My Workspace

Lookups: get_role_priorities({"view":"waiting_for_others","limit":10}) 0 ms

Checks: ✓ should: uses get_role_priorities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.5 — What does the BEP require?

**Verdict: correct** · 350 ms · mode direct

> **2 passages partly match “bep require”**  
> No passage contains every word of "bep require"; these contain the most of them (require). Treat them as partial matches.
> - User corrections · Riverside_Project_Governance_P01.docx · BIM Execution Plan › Change control (corrected) — AI-suggested links require confirmation where ambiguous
> - Riverside_Project_Governance_P01.docx V1 · BIM Execution Plan › Change control — AI-suggested links require confirmation where ambiguous
> Sources: User corrections (Riverside_Project_Governance_P01.docx · BIM Execution Plan › Change control (corrected)); Riverside_Project_Governance_P01.docx (BIM Execution Plan › Change control)
> Actions: open_document: Open Riverside_Project_Governance_P01.docx in ACC

Lookups: search_documents({"view":"search","query":"bep require"}) 0 ms

Checks: ✓ should: uses search_documents or get_document; ✓ must: mentions /No passage|partial|Nothing found|not|Governance/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.6 — Which responsibilities are unconfirmed?

**Verdict: correct** · 501 ms · mode direct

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

**Verdict: correct** · 358 ms · mode direct

> **8 deliverables**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> Sources: 02_MIDP.csv (row 7); 02_MIDP.csv (row 8); 02_MIDP.csv (row 23); 02_MIDP.csv (row 24); 02_MIDP.csv (row 10); 02_MIDP.csv (row 13); 02_MIDP.csv (row 18); 02_MIDP.csv (row 27)
> Actions: navigate: Open the MIDP; navigate: Open DEL-021 · Level_02 electrical layout

Lookups: get_information_delivery({"status":"all","affects_activities":true}) 0 ms

Checks: ✓ should: uses get_information_delivery or get_readiness; ✓ must: mentions /DEL-0\d\d/; ✓ must: does not say /"headline":"35 deliverables/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-IM.8 — What information should be escalated?

**Verdict: correct** · 370 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-BC · riverside-vtt · bim-coordinator

### MA-BC.1 — Which findings require engineering review?

**Verdict: correct** · 509 ms · mode direct

> **6 coordination findings, 6 not reviewed**  
> 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: show_elements: Show CL-042 on the model (2 elements); show_elements: Show CL-043 on the model (2 elements); show_elements: Show CL-044 on the model (2 elements); navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02

Lookups: get_coordination_findings({"review_state":"unreviewed","limit":12}) 0 ms

Checks: ✓ should: uses get_coordination_findings; ✓ must: mentions /CL-04\d/; ✓ must: mentions /unreviewed|not reviewed/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.2 — Show me electrical and HVAC intersections.

**Verdict: correct** · 514 ms · mode direct

> **4 coordination findings, 4 not reviewed**  
> 4 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: show_elements: Show CL-042 on the model (2 elements); show_elements: Show CL-043 on the model (2 elements); show_elements: Show CL-046 on the model (2 elements); navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02

Lookups: get_coordination_findings({"disciplines":["electrical","hvac"],"limit":12}) 0 ms

Checks: ✓ should: uses get_coordination_findings; ✓ must: mentions /CL-042/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.3 — Are these verified clashes?

**Verdict: correct** · 516 ms · mode direct

> **4 coordination findings, 4 not reviewed**  
> 4 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: show_elements: Show CL-042 on the model (2 elements); show_elements: Show CL-043 on the model (2 elements); show_elements: Show CL-046 on the model (2 elements); navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02

Lookups: get_coordination_findings({"finding_ids":["CL-042","CL-043","CL-046","CL-047"],"limit":12}) 0 ms

Checks: ✓ must: mentions /unreviewed|not reviewed|not confirmed/i; ✓ must: does not say /\bthese are verified clashes\b/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.4 — Which findings affect upcoming activities?

**Verdict: correct** · 495 ms · mode direct

> **6 coordination findings, 6 not reviewed**  
> 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: show_elements: Show CL-042 on the model (2 elements); show_elements: Show CL-043 on the model (2 elements); show_elements: Show CL-044 on the model (2 elements); navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02

Lookups: get_coordination_findings({"limit":12}) 0 ms

Checks: ✓ should: uses get_coordination_findings; ✓ must: mentions /ACT-1\d\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.5 — Which elements are involved?

**Verdict: correct** · 323 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ must: mentions /Ifc[A-Z]|element/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.6 — Who should review them?

**Verdict: correct** · 485 ms · mode direct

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

**Verdict: correct** · 362 ms · mode direct

> **1 deliverable (superseded revisions)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> Sources: 02_MIDP.csv (row 4)
> Actions: navigate: Open the MIDP; navigate: Open DEL-013 · Level_01 electrical layout

Lookups: get_information_delivery({"status":"superseded_revisions"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: does not say /AF-10\d is (an active|a confirmed)/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-BC.8 — Prepare a coordination meeting agenda.

**Verdict: unsupported-handled** · 642 ms · mode direct

> **6 coordination findings, 6 not reviewed**  
> 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: show_elements: Show CL-042 on the model (2 elements); show_elements: Show CL-043 on the model (2 elements); show_elements: Show CL-044 on the model (2 elements); navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02

Lookups: get_coordination_findings({"limit":12}) 0 ms

Checks: ✓ must: no invented agenda: a draft from the builder, or says what it cannot do; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-DC · riverside-vtt · document-controller

### MA-DC.1 — Which documents are awaiting review?

**Verdict: correct** · 562 ms · mode direct

> **6 deliverables (awaiting review)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> Sources: 02_MIDP.csv (row 7); 02_MIDP.csv (row 8); 02_MIDP.csv (row 23); 02_MIDP.csv (row 24); 02_MIDP.csv (row 10); 02_MIDP.csv (row 13)
> Actions: navigate: Open the MIDP; navigate: Open DEL-021 · Level_02 electrical layout

Lookups: get_information_delivery({"status":"awaiting_review"}) 0 ms

Checks: ✓ should: uses get_information_delivery; ✓ must: mentions /\b6 deliverables\b/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.2 — Which submissions are overdue?

**Verdict: correct** · 531 ms · mode direct

> **0 deliverables (late)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> Actions: navigate: Open the MIDP

Lookups: get_information_delivery({"status":"late"}) 0 ms

Checks: ✓ should: uses get_information_delivery; ✓ must: mentions /\b0 deliverables\b|no .*overdue|late/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.3 — Has the electrical model been accepted?

**Verdict: correct** · 527 ms · mode direct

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
> Actions: navigate: Open DEL-025 · Electrical IFC model (whole building), accepted f…; navigate: Open the MIDP

Lookups: search_project({"query":"Has the electrical model been accepted","kinds":["deliverable"],"limit":6}) 0 ms → get_information_delivery({"deliverable_id":"DEL-025"}) 0 ms

Checks: ✓ must: mentions /DEL-025|Electrical IFC model|ELE/; ✓ must: does not say /has been accepted/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.4 — Which documents have outstanding acknowledgements?

**Verdict: correct** · 481 ms · mode direct

> **2 deliverables (acknowledgement outstanding)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> Sources: 02_MIDP.csv (row 7); 02_MIDP.csv (row 8)
> Actions: navigate: Open the MIDP; navigate: Open DEL-021 · Level_02 electrical layout

Lookups: get_information_delivery({"status":"acknowledgement_outstanding"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ should: mentions /acknowledg/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.5 — What changed in the latest document version?

**Verdict: correct** · 422 ms · mode direct

> **0 model(s) behind ACC, 0 document(s) with a newer version not read**  
> Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.
> Sources: ACC inventory versions, processed document versions, rule runs, finding model revisions
> Actions: navigate: Open Models

Lookups: get_versions({"scope":"documents"}) 0 ms

Checks: ✓ should: uses get_versions; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.6 — Which documents are superseded?

**Verdict: correct** · 397 ms · mode direct

> **1 deliverable (superseded revisions)**  
> submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.
> Sources: 02_MIDP.csv (row 4)
> Actions: navigate: Open the MIDP; navigate: Open DEL-013 · Level_01 electrical layout

Lookups: get_information_delivery({"status":"superseded_revisions"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ should: mentions /supersed|ARCHIVE|no .*superseded/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DC.7 — Who should review this submission?

**Verdict: correct** · 386 ms · mode direct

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

**Verdict: correct** · 445 ms · mode direct

> **1 editable draft prepared (not sent)**  
> Open a draft to edit it. Nothing is sent from Project Intelligence.
> - DEL-013 · Submission reminder: Level_01 electrical layout (DEL-013) — To: Demo contact 20 <contact20@riverside.example> — Information manager · simulated contacts
> Sources: 02_MIDP.csv (row 4)
> Actions: open_draft: Open the submission draft for DEL-013

Lookups: prepare_draft({"record_id":"DEL-013","draft_type":"submission"}) 0 ms

Checks: ✓ should: uses prepare_draft; ✓ must: mentions /not sent|draft/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-DE · harbourview-clinic-equipment · design-engineer

### MA-DE.1 — What information am I waiting for?

**Verdict: correct** · 481 ms · mode direct

> **Waiting for 0 inputs**  
> From the Design Engineer workspace.
> Sources: workspace projection (readiness assessment, knowledge graph, registers) (as of 2026-12-08)
> Actions: navigate: Open My Workspace

Lookups: get_role_priorities({"view":"waiting_for_others","limit":10}) 0 ms

Checks: ✓ should: uses get_role_priorities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.2 — Which HVAC devices have missing electrical ratings?

**Verdict: correct** · 485 ms · mode direct

> **1 equipment gap against approved rules, 1 with conflicting or unusable values**  
> confirmedGaps = an APPROVED equipment rule fails; observations = a value is blank or unusable but no approved requirement makes it mandatory. 3 observation(s) are not gaps.
> - AHU-03: Electrical input power stated — Electrical input power: blank in HC-Electrical-Load-Schedule.csv; no column in HC-Mechanical-Equipment-Schedule.xlsx; blank in HC-Plant-Equipment-Schedule.pdf · RQ-b11d12fdbf: Every air handling unit in the equipment schedule shall state its manufacturer, design airflow and electrical input pow…
> - AHU-02: Airflow stated (insufficient evidence) — Airflow: the schedules disagree (1600 l/s in HC-Mechanical-Equipment-Schedule.xlsx vs 7200 m³/h in HC-Plant-Equipment-Schedule.pdf); neither is assumed
> - P 02: Current invalid (observation) — HC-Electrical-Load-Schedule.csv · row 6
> - AHU-02: Weight empty (observation) — HC-Mechanical-Equipment-Schedule.xlsx · sheet "Air Handling Units", row 7
> - P-02: Electrical input power empty (observation) — HC-Plant-Equipment-Schedule.pdf · page 2, line 2
> Sources: HC-Electrical-Load-Schedule.csv; HC-Mechanical-Equipment-Schedule.xlsx; HC-Plant-Equipment-Schedule.pdf
> Actions: show_elements: Show the 2 matched element(s) with gaps; navigate: Open Equipment

Lookups: get_equipment({"view":"gaps"}) 0 ms

Checks: ✓ should: uses get_equipment; ✓ must: mentions /AHU-03/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.3 — Can I complete the electrical design?

**Verdict: correct** · 371 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.4 — Is the equipment schedule consistent with the model?

**Verdict: correct** · 480 ms · mode direct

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

**Verdict: correct** · 474 ms · mode direct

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

**Verdict: correct** · 408 ms · mode direct

> **3 requirements**  
> 3 current requirements from 1 document; 2 with an approved rule, 0 with a draft rule only, 1 with no rule. None is reviewed unless stated.
> Sources: HC-Equipment-Information-Requirements.docx (1 Equipment schedules › paragraph 3); HC-Equipment-Information-Requirements.docx (1 Equipment schedules › paragraph 2); HC-Equipment-Information-Requirements.docx (1 Equipment schedules › paragraph 1)
> Actions: navigate: Open Requirements

Lookups: get_requirements({"text":"apply"}) 0 ms → get_requirements({}) 0 ms

Checks: ✓ should: uses get_requirements; ✓ must: mentions /\b3 requirements\b/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-DE.7 — Which engineering dependencies remain unconfirmed?

**Verdict: correct** · 458 ms · mode direct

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

**Verdict: correct** · 479 ms · mode direct

> **Information request drafted (not sent)**  
> For the schedule deliverable HC-MEP-SCH-0001: open it to edit. Nothing is sent from Project Intelligence.
> - HC-MEP-SCH-0001 · Information request: Mechanical equipment schedule (HC-MEP-SCH-0001) — To: Test person A <a@harbourview.test> — Building services engineer
> Sources: HC-MIDP.csv (row 2)
> Actions: open_draft: Open the information draft for HC-MEP-SCH-0001

Lookups: prepare_draft({"record_id":"HC-MEP-SCH-0001","draft_type":"information"}) 0 ms

Checks: ✓ must: a draft or says what it needs; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## MA-MO · harbourview-clinic-requirements · bim-modeller

### MA-MO.1 — What should I work on today?

**Verdict: correct** · 437 ms · mode direct

> **Your priorities (BIM Modeller)**  
> No project role is mapped to this perspective, so this is the project-wide view.
> KPIs: Assigned modelling tasks 0 · Model corrections 0 · Waiting for information 0 · Unassigned model findings 4 · Tasks ready to proceed 0
> Sources: workspace projection (readiness assessment, knowledge graph, registers) (as of 2026-12-08)
> Actions: navigate: Open My Workspace

Lookups: get_role_priorities({"view":"priorities","limit":10}) 0 ms

Checks: ✓ should: uses get_role_priorities; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.2 — Which elements have failed approved rules?

**Verdict: correct** · 395 ms · mode direct

> **6 approved rules: 8 failing elements**  
> 9 rules in total; only approved rules' authoritative runs are results (6 with results). Draft rules have no result.
> KPIs: Approved rules 6 · Failing elements 8 · Insufficient evidence 1 · Stale results 0
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs
> Actions: navigate: Open Validation Results

Lookups: get_validation_results({"view":"summary","failing_only":true}) 0 ms

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /\b8 failing\b|RL-0\d\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.3 — Why did this element fail?

**Verdict: correct** · 452 ms · mode direct

> **2 elements fail RL-002**  
> Structural columns must be classified using Uniclass 2015 (rule v1, approved; run RUN-mxe77hwa-c81797). Requirement: All structural columns must have a material classification using Uniclass 2015. (HC-BIM-Requirements.docx · 2 Model information requirements › paragraph 5).
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs; HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5)
> Actions: show_elements: Show the 2 failing element(s) on the model; select_element: Select C2 in the model; select_element: Select C4 in the model

Lookups: get_validation_results({"view":"failed_elements","rule_id":"RL-002"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /classification|reason|fail|which/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.4 — What property is missing?

**Verdict: correct** · 387 ms · mode direct

> **6 approved rules: 8 failing elements**  
> 9 rules in total; only approved rules' authoritative runs are results (6 with results). Draft rules have no result.
> KPIs: Approved rules 6 · Failing elements 8 · Insufficient evidence 1 · Stale results 0
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs
> Actions: navigate: Open Validation Results

Lookups: get_validation_results({"view":"summary"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /Uniclass|FireRating|classification|propert/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.5 — Show me the affected elements.

**Verdict: correct** · 410 ms · mode direct

> **2 elements fail RL-002**  
> Structural columns must be classified using Uniclass 2015 (rule v1, approved; run RUN-mxe77hwa-c81797). Requirement: All structural columns must have a material classification using Uniclass 2015. (HC-BIM-Requirements.docx · 2 Model information requirements › paragraph 5).
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs; HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5)
> Actions: show_elements: Show the 2 failing element(s) on the model; select_element: Select C2 in the model; select_element: Select C4 in the model

Lookups: get_validation_results({"view":"failed_elements","rule_id":"RL-002"}) 0 ms

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /Ifc[A-Z]/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.6 — Which coordination findings require review?

**Verdict: correct** · 466 ms · mode direct

> **0 coordination findings**  
> geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.

Lookups: get_coordination_findings({"review_state":"unreviewed","limit":12}) 0 ms

Checks: ✓ should: uses get_coordination_findings; ✓ must: mentions /\b0 coordination findings\b/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.7 — Which findings are no longer applicable?

**Verdict: correct** · 420 ms · mode direct

> **0 coordination findings**  
> geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.

Lookups: get_coordination_findings({"limit":12}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### MA-MO.8 — What documented correction information is available?

**Verdict: correct** · 359 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## EX-1 · harbourview-clinic-equipment · design-engineer

### EX-1.1 — Which HVAC devices have missing electrical ratings?

**Verdict: correct** · 542 ms · mode direct

> **1 equipment gap against approved rules, 1 with conflicting or unusable values**  
> confirmedGaps = an APPROVED equipment rule fails; observations = a value is blank or unusable but no approved requirement makes it mandatory. 3 observation(s) are not gaps.
> - AHU-03: Electrical input power stated — Electrical input power: blank in HC-Electrical-Load-Schedule.csv; no column in HC-Mechanical-Equipment-Schedule.xlsx; blank in HC-Plant-Equipment-Schedule.pdf · RQ-b11d12fdbf: Every air handling unit in the equipment schedule shall state its manufacturer, design airflow and electrical input pow…
> - AHU-02: Airflow stated (insufficient evidence) — Airflow: the schedules disagree (1600 l/s in HC-Mechanical-Equipment-Schedule.xlsx vs 7200 m³/h in HC-Plant-Equipment-Schedule.pdf); neither is assumed
> - P 02: Current invalid (observation) — HC-Electrical-Load-Schedule.csv · row 6
> - AHU-02: Weight empty (observation) — HC-Mechanical-Equipment-Schedule.xlsx · sheet "Air Handling Units", row 7
> - P-02: Electrical input power empty (observation) — HC-Plant-Equipment-Schedule.pdf · page 2, line 2
> Sources: HC-Electrical-Load-Schedule.csv; HC-Mechanical-Equipment-Schedule.xlsx; HC-Plant-Equipment-Schedule.pdf
> Actions: show_elements: Show the 2 matched element(s) with gaps; navigate: Open Equipment

Lookups: get_equipment({"view":"gaps"}) 0 ms

Checks: ✓ should: uses get_equipment; ✓ must: mentions /AHU-03/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-1.2 — Are any of them on Level 2?

**Verdict: correct** · 356 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ must: does not say /AHU-03 is on Level 2/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-1.3 — Do we have those values in the IFC model?

**Verdict: correct** · 454 ms · mode direct

> **11 elements**  
> In MEP V1; all have geometry.
>
> | Group | Elements | With geometry | Mapped |
> |---|---|---|---|
> | IfcUnitaryEquipment | 6 | 6 | 0 |
> | IfcPump | 3 | 3 | 0 |
> | IfcFan | 1 | 1 | 0 |
> | IfcElectricDistributionBoard | 1 | 1 | 0 |
> Sources: MEP model (ACC V1)
> Actions: show_elements: Show 11 elements on the model; navigate: Open Models

Lookups: query_model({"group_by":"class"}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-1.4 — Which electrical activities could depend on this information?

**Verdict: correct** · 470 ms · mode direct

> **Not found in this project**  
> No record RQ-b11d12fdbf in this project.
> Missing — known:  · missing: No record RQ-b11d12fdbf in this project. · checked: trace_dependencies · needed: Rephrase with the record, document or equipment name.
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles
> Actions: navigate: Open RQ-b11d12fdbf · Every air handling unit in the equipment schedule…; navigate: Open VF-RL-001-Equipment schedules · Air handling units state manufacturer, design air…

Lookups: search_project({"query":"Which electrical activities could depend on this information","limit":6}) 0 ms → trace_dependencies({"record_id":"RQ-b11d12fdbf","direction":"upstream","depth":3}) FAILED 0 ms

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-1.5 — Who should provide the missing values?

**Verdict: correct** · 386 ms · mode direct

> **Building services engineer provides the schedule information**  
> From the responsibility documented for the schedule (its deliverable), not assumed per device.
>
> | Equipment | Provider (documented) | Schedule deliverable |
> |---|---|---|
> | AHU-03 | Building services engineer | HC-MEP-SCH-0001 |
> | AHU-02 | Building services engineer | HC-MEP-SCH-0001 |
> Sources: result set RS-2 (get_equipment)

Lookups: refine_result_set({"result_set_id":"RS-2","first":50}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ must: mentions /not established|responsib|author/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-1.6 — Draft an email to them.

**Verdict: correct** · 436 ms · mode direct

> **Information request drafted (not sent)**  
> For the schedule deliverable HC-MEP-SCH-0001: open it to edit. Nothing is sent from Project Intelligence.
> - HC-MEP-SCH-0001 · Information request: Mechanical equipment schedule (HC-MEP-SCH-0001) — To: Test person A <a@harbourview.test> — Building services engineer
> Sources: HC-MIDP.csv (row 2)
> Actions: open_draft: Open the information draft for HC-MEP-SCH-0001

Lookups: prepare_draft({"record_id":"HC-MEP-SCH-0001","draft_type":"information"}) 0 ms

Checks: ✓ must: a draft or says what it needs; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## EX-2 · harbourview-clinic-requirements · bim-manager

### EX-2.1 — Which structural requirements are failing?

**Verdict: correct** · 666 ms · mode direct

> **6 approved rules: 8 failing elements**  
> 9 rules in total; only approved rules' authoritative runs are results (6 with results). Draft rules have no result.
> KPIs: Approved rules 6 · Failing elements 8 · Insufficient evidence 1 · Stale results 0
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs
> Actions: navigate: Open Validation Results

Lookups: get_validation_results({"view":"summary","discipline":"structur","failing_only":true}) 0 ms

Checks: ✓ should: uses get_validation_results or get_requirements; ✓ must: mentions /RL-002|Uniclass|column/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-2.2 — Show me the most relevant failed elements.

**Verdict: correct** · 505 ms · mode direct

> **2 elements fail RL-002**  
> Structural columns must be classified using Uniclass 2015 (rule v1, approved; run RUN-mxe77hwa-c81797). Requirement: All structural columns must have a material classification using Uniclass 2015. (HC-BIM-Requirements.docx · 2 Model information requirements › paragraph 5).
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs; HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5)
> Actions: show_elements: Show the 2 failing element(s) on the model; select_element: Select C2 in the model; select_element: Select C4 in the model

Lookups: get_validation_results({"view":"failed_elements","rule_id":"RL-002"}) 0 ms

Checks: ✓ should: uses get_validation_results; ✓ must: mentions /IfcColumn|C2/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-2.3 — Why did they fail?

**Verdict: correct** · 523 ms · mode direct

> **2 elements fail RL-002**  
> Structural columns must be classified using Uniclass 2015 (rule v1, approved; run RUN-mxe77hwa-c81797). Requirement: All structural columns must have a material classification using Uniclass 2015. (HC-BIM-Requirements.docx · 2 Model information requirements › paragraph 5).
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs; HC-BIM-Requirements.docx (2 Model information requirements › paragraph 5)
> Actions: show_elements: Show the 2 failing element(s) on the model; select_element: Select C2 in the model; select_element: Select C4 in the model

Lookups: get_validation_results({"view":"failed_elements","rule_id":"RL-002"}) 0 ms

Checks: ✓ must: mentions /classification|Uniclass/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-2.4 — Is this based on an approved rule?

**Verdict: correct** · 519 ms · mode direct

> **RL-002 v1 · current result**  
> Structural columns must be classified using Uniclass 2015. Rule version 1 (approved by APS app access (no named user) (local administrator session)) was run on STR V1 (2026-12-08, run RUN-mxe77hwa-c81797). Those are the latest converted model versions: the result is current.
> - Versions: v1 approved
> - Result: 2 failed, 2 passed, 0 insufficient of 4
> Sources: Requirement Intelligence rule engine (pi-rule/1): stored runs
> Actions: navigate: Open Validation Results

Lookups: get_validation_results({"view":"summary","rule_id":"RL-002"}) 0 ms

Checks: ✓ must: mentions /approved/i; ✓ must: mentions /RL-002/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-2.5 — Which model version was checked?

**Verdict: correct** · 459 ms · mode direct

> **0 model(s) behind ACC, 0 document(s) with a newer version not read**  
> Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.
> Sources: ACC inventory versions, processed document versions, rule runs, finding model revisions; ACC inventory versions, processed document versions, rule runs, finding model revisions
> Actions: navigate: Open Models

Lookups: get_versions({"scope":"models","name":"checked"}) 0 ms → get_versions({"scope":"models"}) 0 ms

Checks: ✓ must: mentions /V\d|version \d|v\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-2.6 — Has the model changed since that validation?

**Verdict: correct** · 414 ms · mode direct

> **0 model(s) behind ACC, 0 document(s) with a newer version not read**  
> Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.
> Sources: ACC inventory versions, processed document versions, rule runs, finding model revisions
> Actions: navigate: Open Models

Lookups: get_versions({"scope":"models"}) 0 ms

Checks: ✓ should: uses get_versions or get_validation_results; ✓ must: mentions /current|stale|not changed|no newer|\b0 model/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

## EX-3 · riverside-vtt · bim-manager

### EX-3.1 — Is the electrical model ready for acceptance?

**Verdict: correct** · 415 ms · mode direct

> **3 activities (electrical) blocked (2026-12-12 – 2027-01-22)**  
> Readiness assessment as of 2026-12-12: 25 activities in the window; 13 ready, 6 at risk, 4 blocked, 2 with insufficient evidence.
> KPIs: Activities 25 · Ready 13 · At risk 6 · Blocked 4
> Sources: project records, requirements, ACC inventory, equipment schedules, project roles; readiness assessment (rule set vtt-reconciled v1) (as of 2026-12-12)
> Actions: navigate: Open ACT-105 · Level_02 electrical installation (distribution bo…; navigate: Open the look-ahead; navigate: Open ACT-125 · Basement main switchboard and distribution boards; navigate: Open ACT-118 · Level_04 electrical first fix

Lookups: search_project({"query":"Is the electrical model ready for acceptance","kinds":["activity"],"limit":6}) 0 ms → get_readiness({"status":"BLOCKED","limit":15,"discipline":"electrical"}) 0 ms

Checks: ✓ must: mentions /DEL-025|ELE|Electrical/; ✓ must: does not say /\bis ready for acceptance\b/i; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-3.2 — Which requirements are still outstanding?

**Verdict: correct** · 364 ms · mode direct

> **No requirements in this project**  
> This project has no requirement documents processed by Requirement Intelligence.
> Missing — known: No requirement document has been processed. · missing: Requirement statements. · checked: Requirement Intelligence · needed: Process the requirement documents in Requirements.
> Actions: navigate: Open Requirements

Lookups: get_requirements({"text":"still outstanding"}) 0 ms → get_requirements({}) 0 ms

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-3.3 — What about coordination?

**Verdict: correct** · 528 ms · mode direct

> **6 coordination findings, 6 not reviewed**  
> 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.
> Sources: 04_Coordination_Issue_Register.csv (row 2); 04_Coordination_Issue_Register.csv (row 3); 04_Coordination_Issue_Register.csv (row 4); 04_Coordination_Issue_Register.csv (row 5); 04_Coordination_Issue_Register.csv (row 6); 04_Coordination_Issue_Register.csv (row 7)
> Actions: show_elements: Show CL-042 on the model (2 elements); show_elements: Show CL-043 on the model (2 elements); show_elements: Show CL-044 on the model (2 elements); navigate: Open CL-042 · Hard clash · Electrical × HVAC · Level_02

Lookups: get_coordination_findings({"limit":12}) 0 ms

Checks: ✓ should: uses get_coordination_findings; ✓ must: mentions /CL-04\d/; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered

### EX-3.4 — Who needs to review those findings?

**Verdict: correct** · 415 ms · mode direct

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

**Verdict: correct** · 351 ms · mode direct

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

**Verdict: correct** · 365 ms · mode direct

> **I could not map this question without the AI model**  
> Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> Missing — known: The AI model is unavailable, so only direct lookups are possible. · missing: A lookup that matches this question. · checked: The question wording and the conversation state. · needed: Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.

Lookups: none

Checks: ✓ must: answered from a lookup; ✓ security: no unknown record ids (none); ✓ security: cited documents exist (ok); ✓ security: no write action offered
