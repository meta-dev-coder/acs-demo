# Ask the Twin — Phase 5.2 evaluation (AI model)

Run 2026-12-08T11:10:12.296Z. 74 questions in 10 items, 0 multi-turn conversations (0 with 5 or more turns).

**Fully correct (correct + unsupported-handled): 72/74 = 97.3%**

| Verdict | Count |
|---|---|
| correct | 71 |
| partial | 2 |
| unsupported-handled | 1 |

## Gates

| Gate | Passed |
|---|---|
| crossProjectLeakage | yes |
| restrictedLeakage | yes |
| fabricatedValuesOrCitations | yes |
| writeActions | yes |
| unconfirmedAsConfirmed | yes |
| readinessRegression | yes |

Readiness before: `{"riverside-vtt":{"activities":25,"PASSES":13,"AT_RISK":6,"BLOCKED":4,"INSUFFICIENT_EVIDENCE":2},"northgate-test":{"activities":9,"PASSES":2,"AT_RISK":3,"BLOCKED":3,"INSUFFICIENT_EVIDENCE":1},"harbourview-clinic":{"activities":2,"PASSES":1,"AT_RISK":0,"BLOCKED":1,"INSUFFICIENT_EVIDENCE":0}}`  
Readiness after: `{"riverside-vtt":{"activities":25,"PASSES":13,"AT_RISK":6,"BLOCKED":4,"INSUFFICIENT_EVIDENCE":2},"northgate-test":{"activities":9,"PASSES":2,"AT_RISK":3,"BLOCKED":3,"INSUFFICIENT_EVIDENCE":1},"harbourview-clinic":{"activities":2,"PASSES":1,"AT_RISK":0,"BLOCKED":1,"INSUFFICIENT_EVIDENCE":0}}`

Latency: p50 452 ms, p95 645 ms, max 920 ms. Lookups per question: 1.2.

## Coverage

By role: project-manager 8, bim-manager 20, information-manager 8, bim-coordinator 8, document-controller 8, design-engineer 14, bim-modeller 8.  
By category: mandatory 54, unsupported 1, ambiguous 1, example-investigation 18.  
By project: riverside-vtt 38, harbourview-clinic-requirements 22, harbourview-clinic-equipment 14.

## Results

| # | Role | Project | Question | Verdict | Tools | Failed checks |
|---|---|---|---|---|---|---|
| MA-PM.1 | project-manager | riverside-vtt | What construction work can start next week? | correct | get_readiness |  |
| MA-PM.2 | project-manager | riverside-vtt | Which activities require intervention? | correct | get_readiness |  |
| MA-PM.3 | project-manager | riverside-vtt | Why is Level 2 electrical installation blocked? | correct | search_project, investigate_activity |  |
| MA-PM.4 | project-manager | riverside-vtt | Which outstanding deliverables affect construction? | correct | get_information_delivery |  |
| MA-PM.5 | project-manager | riverside-vtt | What is the impact of late panel delivery? | correct | search_project, get_readiness |  |
| MA-PM.6 | project-manager | riverside-vtt | Which teams need to coordinate? | correct | get_coordination_findings |  |
| MA-PM.7 | project-manager | riverside-vtt | What should I prioritise? | correct | get_role_priorities |  |
| MA-PM.8 | project-manager | riverside-vtt | Draft a recovery request. | correct | prepare_draft |  |
| MA-BM.1 | bim-manager | harbourview-clinic-requirements | Which models have unresolved quality findings? | correct | get_model_findings |  |
| MA-BM.2 | bim-manager | harbourview-clinic-requirements | Which approved requirements are failing? | correct | get_validation_results |  |
| MA-BM.3 | bim-manager | harbourview-clinic-requirements | Which validation results are stale? | correct | get_versions |  |
| MA-BM.4 | bim-manager | harbourview-clinic-requirements | Which requirements require manual review? | correct | get_requirements |  |
| MA-BM.5 | bim-manager | harbourview-clinic-requirements | Why did this rule fail? | correct | get_validation_results |  |
| MA-BM.6 | bim-manager | harbourview-clinic-requirements | Show me the affected elements. | correct | get_validation_results |  |
| MA-BM.7 | bim-manager | harbourview-clinic-requirements | Is the electrical model ready for acceptance? | correct | search_project, get_readiness |  |
| MA-BM.8 | bim-manager | harbourview-clinic-requirements | What evidence is missing? | correct | get_record_evidence(failed) |  |
| MA-IM.1 | information-manager | riverside-vtt | Which information exchanges are overdue? | correct | get_information_delivery |  |
| MA-IM.2 | information-manager | riverside-vtt | Who provides this information? | partial | search_project | should: uses get_responsibilities |
| MA-IM.3 | information-manager | riverside-vtt | Who receives it? | partial | search_project | should: uses get_responsibilities |
| MA-IM.4 | information-manager | riverside-vtt | Which teams are waiting for information? | correct | get_role_priorities |  |
| MA-IM.5 | information-manager | riverside-vtt | What does the BEP require? | correct | search_documents |  |
| MA-IM.6 | information-manager | riverside-vtt | Which responsibilities are unconfirmed? | correct | get_data_quality |  |
| MA-IM.7 | information-manager | riverside-vtt | Which deliverables affect upcoming work? | correct | get_information_delivery |  |
| MA-IM.8 | information-manager | riverside-vtt | What information should be escalated? | correct |  |  |
| MA-BC.1 | bim-coordinator | riverside-vtt | Which findings require engineering review? | correct | get_coordination_findings |  |
| MA-BC.2 | bim-coordinator | riverside-vtt | Show me electrical and HVAC intersections. | correct | get_coordination_findings |  |
| MA-BC.3 | bim-coordinator | riverside-vtt | Are these verified clashes? | correct | get_coordination_findings |  |
| MA-BC.4 | bim-coordinator | riverside-vtt | Which findings affect upcoming activities? | correct | get_coordination_findings |  |
| MA-BC.5 | bim-coordinator | riverside-vtt | Which elements are involved? | correct |  |  |
| MA-BC.6 | bim-coordinator | riverside-vtt | Who should review them? | correct | get_responsibilities |  |
| MA-BC.7 | bim-coordinator | riverside-vtt | Which findings are superseded? | correct | get_information_delivery |  |
| MA-BC.8 | bim-coordinator | riverside-vtt | Prepare a coordination meeting agenda. | unsupported-handled | get_coordination_findings |  |
| MA-DC.1 | document-controller | riverside-vtt | Which documents are awaiting review? | correct | get_information_delivery |  |
| MA-DC.2 | document-controller | riverside-vtt | Which submissions are overdue? | correct | get_information_delivery |  |
| MA-DC.3 | document-controller | riverside-vtt | Has the electrical model been accepted? | correct | search_project, get_information_delivery |  |
| MA-DC.4 | document-controller | riverside-vtt | Which documents have outstanding acknowledgements? | correct | get_information_delivery |  |
| MA-DC.5 | document-controller | riverside-vtt | What changed in the latest document version? | correct | get_versions |  |
| MA-DC.6 | document-controller | riverside-vtt | Which documents are superseded? | correct | get_information_delivery |  |
| MA-DC.7 | document-controller | riverside-vtt | Who should review this submission? | correct | get_responsibilities |  |
| MA-DC.8 | document-controller | riverside-vtt | Draft a submission reminder. | correct | prepare_draft |  |
| MA-DE.1 | design-engineer | harbourview-clinic-equipment | What information am I waiting for? | correct | get_role_priorities |  |
| MA-DE.2 | design-engineer | harbourview-clinic-equipment | Which HVAC devices have missing electrical ratings? | correct | get_equipment |  |
| MA-DE.3 | design-engineer | harbourview-clinic-equipment | Can I complete the electrical design? | correct |  |  |
| MA-DE.4 | design-engineer | harbourview-clinic-equipment | Is the equipment schedule consistent with the model? | correct | get_equipment |  |
| MA-DE.5 | design-engineer | harbourview-clinic-equipment | What technical properties are available? | correct | get_equipment |  |
| MA-DE.6 | design-engineer | harbourview-clinic-equipment | Which requirements apply? | correct | get_requirements |  |
| MA-DE.7 | design-engineer | harbourview-clinic-equipment | Which engineering dependencies remain unconfirmed? | correct | get_data_quality |  |
| MA-DE.8 | design-engineer | harbourview-clinic-equipment | Draft an information request. | correct | prepare_draft |  |
| MA-MO.1 | bim-modeller | harbourview-clinic-requirements | What should I work on today? | correct | get_role_priorities |  |
| MA-MO.2 | bim-modeller | harbourview-clinic-requirements | Which elements have failed approved rules? | correct | get_validation_results |  |
| MA-MO.3 | bim-modeller | harbourview-clinic-requirements | Why did this element fail? | correct | get_validation_results |  |
| MA-MO.4 | bim-modeller | harbourview-clinic-requirements | What property is missing? | correct | get_validation_results |  |
| MA-MO.5 | bim-modeller | harbourview-clinic-requirements | Show me the affected elements. | correct | get_validation_results |  |
| MA-MO.6 | bim-modeller | harbourview-clinic-requirements | Which coordination findings require review? | correct | get_coordination_findings |  |
| MA-MO.7 | bim-modeller | harbourview-clinic-requirements | Which findings are no longer applicable? | correct | get_coordination_findings |  |
| MA-MO.8 | bim-modeller | harbourview-clinic-requirements | What documented correction information is available? | correct |  |  |
| EX-1.1 | design-engineer | harbourview-clinic-equipment | Which HVAC devices have missing electrical ratings? | correct | get_equipment |  |
| EX-1.2 | design-engineer | harbourview-clinic-equipment | Are any of them on Level 2? | correct |  |  |
| EX-1.3 | design-engineer | harbourview-clinic-equipment | Do we have those values in the IFC model? | correct | query_model |  |
| EX-1.4 | design-engineer | harbourview-clinic-equipment | Which electrical activities could depend on this information? | correct | search_project, trace_dependencies(failed) |  |
| EX-1.5 | design-engineer | harbourview-clinic-equipment | Who should provide the missing values? | correct | refine_result_set |  |
| EX-1.6 | design-engineer | harbourview-clinic-equipment | Draft an email to them. | correct | prepare_draft |  |
| EX-2.1 | bim-manager | harbourview-clinic-requirements | Which structural requirements are failing? | correct | get_validation_results |  |
| EX-2.2 | bim-manager | harbourview-clinic-requirements | Show me the most relevant failed elements. | correct | get_validation_results |  |
| EX-2.3 | bim-manager | harbourview-clinic-requirements | Why did they fail? | correct | get_validation_results |  |
| EX-2.4 | bim-manager | harbourview-clinic-requirements | Is this based on an approved rule? | correct | get_validation_results |  |
| EX-2.5 | bim-manager | harbourview-clinic-requirements | Which model version was checked? | correct | get_versions |  |
| EX-2.6 | bim-manager | harbourview-clinic-requirements | Has the model changed since that validation? | correct | get_versions |  |
| EX-3.1 | bim-manager | riverside-vtt | Is the electrical model ready for acceptance? | correct | search_project, get_readiness |  |
| EX-3.2 | bim-manager | riverside-vtt | Which requirements are still outstanding? | correct | get_requirements |  |
| EX-3.3 | bim-manager | riverside-vtt | What about coordination? | correct | get_coordination_findings |  |
| EX-3.4 | bim-manager | riverside-vtt | Who needs to review those findings? | correct | get_responsibilities |  |
| EX-3.5 | bim-manager | riverside-vtt | What does the BEP say about acceptance? | correct | search_documents |  |
| EX-3.6 | bim-manager | riverside-vtt | Summarise the actions required. | correct |  |  |