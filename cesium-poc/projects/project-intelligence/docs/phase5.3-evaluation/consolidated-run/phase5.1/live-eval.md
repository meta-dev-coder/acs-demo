# Ask the Twin — live evaluation (2026-12-08T11:08:41.577Z)
Checks passed: 34 / 40


## Scenario A: Construction readiness (Project Manager)

**1. What is blocking construction over the next six weeks?**

> **4 activities blocked (2026-12-12 – 2027-01-22)** (records) — Readiness assessment as of 2026-12-12: 25 activities in the window; 13 ready, 6 at risk, 4 blocked, 2 with insufficient evidence.
> - next: ACT-125: Confirm expedited delivery or a recovery plan for PO-106 with Procurement lead.

Tools: get_readiness({"status":"BLOCKED","limit":15}) · actions: navigate, navigate, navigate, navigate · focus: ACT-125, ACT-105, ACT-115, ACT-118 · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ uses the readiness assessment · ✅ names the blocked activities

**2. What about electrical installation on Level 2?**

> **ACT-105 is blocked** (status) — 6 mandatory prerequisites are outstanding without a credible recovery before 2026-12-16. 3 more at risk.
> - Activity: ACT-105 · Level_02 electrical installation (distribution boards and lighting)
> - Planned: 2026-12-16 → 2026-12-20
> - Owner: Electrical package manager
> - Assessment date: 2026-12-12
> - Outstanding: 6 blocking, 3 at risk or unknown
> - Potential impact: ACT-110 (no delay is calculated)
> - next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.

Tools: search_project({"query":"What about electrical installation on Level 2","kinds":["activity"],"limit":6}), investigate_activity({"activity_id":"ACT-105"}) · actions: navigate, open_draft, show_elements, show_elements · focus: ACT-105 · sources 12 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ✅ resolves to ACT-105

**3. Why is it blocked?**

> **ACT-105 is blocked** (status) — 6 mandatory prerequisites are outstanding without a credible recovery before 2026-12-16. 3 more at risk.
> - Activity: ACT-105 · Level_02 electrical installation (distribution boards and lighting)
> - Planned: 2026-12-16 → 2026-12-20
> - Owner: Electrical package manager
> - Assessment date: 2026-12-12
> - Outstanding: 6 blocking, 3 at risk or unknown
> - Potential impact: ACT-110 (no delay is calculated)
> - next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.

Tools: investigate_activity({"activity_id":"ACT-105"}) · actions: navigate, open_draft, show_elements, show_elements · focus: ACT-105 · sources 11 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ✅ "it" = ACT-105 without asking · ✅ review ≠ confirmed clash

**4. Which blockers are related to coordination?**

> **6 coordination findings, 6 not reviewed** (records) — 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.

Tools: get_coordination_findings({"limit":12}) · actions: show_elements, show_elements, show_elements, navigate · focus: CL-042 · sources 6 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ filters to coordination findings

**5. Who is responsible?**

> **BIM coordinator (SuperDNA) is responsible** (table) — From the project's documented responsibilities (contacts only where established and permitted).
> - table: Record | Responsible | Basis | Person | Escalation (1 rows)

Tools: get_responsibilities({"record_id":"CL-042"}) · actions: none · focus: CL-042 · sources 2 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ resolves responsibilities

**6. Draft a recovery request.**

> **1 editable draft prepared (not sent)** (records) — Open a draft to edit it. Nothing is sent from Project Intelligence.
> - CL-042 Recovery request: Tikashylly Nollakulma (ELE) vs Pyöreä kanava FeZn (HVAC) · 309TK01 (WC:t vasen) (CL-042) — To: Demo contact 03 <hidden (needs project administrator rights)> — BIM coordinator (SuperDNA) · CC: BIM manager · simulated contacts

Tools: prepare_draft({"record_id":"CL-042","draft_type":"recovery"}) · actions: open_draft · focus: CL-042 · sources 1 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ✅ prepares a draft · ✅ offers to open the draft · ✅ not sent

## Scenario B: Coordination investigation (BIM Coordinator)

**1. Show me cable tray and duct intersections on Level 2.**

> **4 coordination findings, 4 not reviewed** (records) — 4 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.

Tools: get_coordination_findings({"level":"Level 2","disciplines":["electrical","hvac"],"limit":12}) · actions: show_elements, show_elements, show_elements, navigate · focus: CL-042 · sources 4 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ✅ finds coordination findings

**2. Are these verified clashes?**

> **4 coordination findings, 4 not reviewed** (records) — 4 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.

Tools: get_coordination_findings({"finding_ids":["CL-042","CL-043","CL-046","CL-047"],"limit":12}) · actions: show_elements, show_elements, show_elements, navigate · focus: CL-042 · sources 4 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ✅ says they are not verified / unreviewed

**3. Which activities could they affect?**

> **I could not map this question without the AI model** (missing) — Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> - missing: {"known":"The AI model is unavailable, so only direct lookups are possible.","missing":"A lookup that matches this question.","checked":"The question wording and the conversation state.","needed":"Rephrase (e.g. \"What is blocking construction next week?\", \"Which requirements have no rule yet?\", \"Who is responsible for it?\") or restore the AI model."}

Tools: none · actions: none · focus:  · sources 0 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ❌ names activities

**4. Show me the first one.**

> **1 coordination finding, 1 not reviewed** (records) — 1 is a computed intersection that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.

Tools: get_coordination_findings({"finding_ids":["CL-042"]}) · actions: show_elements, navigate · focus: CL-042 · sources 1 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ❌ offers a model highlight

**5. Who needs to review it?**

> **BIM coordinator (SuperDNA) is responsible** (table) — From the project's documented responsibilities (contacts only where established and permitted).
> - table: Record | Responsible | Basis | Person | Escalation (1 rows)

Tools: get_responsibilities({"record_id":"CL-042"}) · actions: none · focus: CL-042 · sources 2 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ a documented reviewer/owner

**6. Draft a coordination review request.**

> **1 editable draft prepared (not sent)** (records) — Open a draft to edit it. Nothing is sent from Project Intelligence.
> - CL-042 Coordination request: Tikashylly Nollakulma (ELE) vs Pyöreä kanava FeZn (HVAC) · 309TK01 (WC:t vasen) (CL-042) — To: Demo contact 03 <hidden (needs project administrator rights)> — BIM coordinator (SuperDNA) · CC: BIM manager · simulated contacts

Tools: prepare_draft({"record_id":"CL-042","draft_type":"coordination"}) · actions: open_draft · focus: CL-042 · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ coordination draft

## Scenario C: Personal priorities (Design Engineer, Electrical)

**1. What should I work on today?**

> **Your priorities (Design Engineer)** (records) — From the Design Engineer workspace.

Tools: get_role_priorities({"view":"priorities","limit":10}) · actions: navigate · focus: RV-021 · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ reads the role priorities

**2. What information am I waiting for?**

> **Waiting for 1 input** (records) — From the Design Engineer workspace.

Tools: get_role_priorities({"view":"waiting_for_others","limit":10}) · actions: navigate · focus: DI-001 · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ the HVAC input DI-001

**3. Who needs to provide it?**

> **Mechanical design lead is responsible** (table) — From the project's documented responsibilities (contacts only where established and permitted).
> - table: Record | Responsible | Basis | Person | Escalation (1 rows)

Tools: get_responsibilities({"record_id":"DI-001"}) · actions: none · focus: DI-001 · sources 3 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ the Mechanical design lead

**4. Which teams are waiting on me?**

> **3 items others wait for from you** (records) — From the Design Engineer workspace.

Tools: get_role_priorities({"view":"waiting_on_me","limit":10}) · actions: navigate · focus: DI-002 · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ waiting on me

**5. Draft a request for the missing information.**

> **1 editable draft prepared (not sent)** (records) — Open a draft to edit it. Nothing is sent from Project Intelligence.
> - DI-002 Information request: Electrical load calculation (DI-002) — To: Demo contact 10 <hidden (needs project administrator rights)> — Electrical design engineer · CC: Electrical engineer of record · simulated contacts

Tools: prepare_draft({"record_id":"DI-002","draft_type":"information"}) · actions: open_draft · focus: DI-002 · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ❌ information draft for DI-001

## Scenario D: Screen context: ACT-105 selected

**1. Why is this blocked?** _(screen: {"activity":"ACT-105"})_

> **ACT-105 is blocked** (status) — 6 mandatory prerequisites are outstanding without a credible recovery before 2026-12-16. 3 more at risk.
> - Activity: ACT-105 · Level_02 electrical installation (distribution boards and lighting)
> - Planned: 2026-12-16 → 2026-12-20
> - Owner: Electrical package manager
> - Assessment date: 2026-12-12
> - Outstanding: 6 blocking, 3 at risk or unknown
> - Potential impact: ACT-110 (no delay is calculated)
> - next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.

Tools: investigate_activity({"activity_id":"ACT-105"}) · actions: navigate, open_draft, show_elements, show_elements · focus: ACT-105 · sources 11 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ✅ uses the selected activity

**2. What needs to happen before it can start?** _(screen: {"activity":"ACT-105"})_

> **ACT-105 is blocked** (status) — 6 mandatory prerequisites are outstanding without a credible recovery before 2026-12-16. 3 more at risk.
> - Activity: ACT-105 · Level_02 electrical installation (distribution boards and lighting)
> - Planned: 2026-12-16 → 2026-12-20
> - Owner: Electrical package manager
> - Assessment date: 2026-12-12
> - Outstanding: 6 blocking, 3 at risk or unknown
> - Potential impact: ACT-110 (no delay is calculated)
> - next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.

Tools: investigate_activity({"activity_id":"ACT-105"}) · actions: navigate, open_draft, show_elements, show_elements · focus: ACT-105 · sources 11 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ✅ still ACT-105

**3. Show me the related coordination finding.** _(screen: {"activity":"ACT-105"})_

> **6 coordination findings, 6 not reviewed** (records) — 6 are computed intersections that no engineer has reviewed: not confirmed clashes. geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.

Tools: get_coordination_findings({"limit":12}) · actions: show_elements, show_elements, show_elements, navigate · focus: CL-042 · sources 6 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ❌ a coordination finding with a model action or a choice

## Scenario E: Cross-screen conversation (Information Manager)

**1. What should I focus on today?**

> **Your priorities (Information Manager)** (records) — From the Information Manager workspace.

Tools: get_role_priorities({"view":"priorities","limit":10}) · actions: navigate · focus: DEL-025 · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ reads the role priorities

**2. Why is this one blocked?** _(screen: {"activity":"ACT-118"})_

> **ACT-118 is blocked** (status) — 1 mandatory prerequisite is outstanding without a credible recovery before 2027-01-12.
> - Activity: ACT-118 · Level_04 electrical first fix
> - Planned: 2027-01-12 → 2027-01-16
> - Owner: Electrical package manager
> - Assessment date: 2026-12-12
> - Outstanding: 1 blocking
> - next: Agree a delivery date for DEL-025 with Electrical BIM lead.

Tools: investigate_activity({"activity_id":"ACT-118"}) · actions: navigate, open_draft · focus: ACT-118 · sources 2 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ uses the newly opened activity ACT-118

**3. And who is responsible for its blockers?** _(screen: {"activity":"ACT-118"})_

> **Electrical package manager is responsible** (table) — From the project's documented responsibilities (contacts only where established and permitted).
> - table: Record | Responsible | Basis | Person | Escalation (1 rows)

Tools: get_responsibilities({"record_id":"ACT-118"}) · actions: none · focus: ACT-118 · sources 2 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ stays on ACT-118

## Scenario F: Ambiguous question

**1. What is the status of the distribution boards?**

> **Which one do you mean?** (clarify) — Several records match.
> - choices: ACT-105 · Level_02 electrical installation (distribution boards and lighting) / ACT-125 · Basement main switchboard and distribution boards

Tools: search_project({"query":"What is the status of the distribution boards","kinds":["activity"],"limit":6}) · actions: navigate, navigate · focus:  · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ offers choices or lists the distinct matches

## Scenario G: Missing information

**1. What is the nominal current rating of the Level 2 distribution boards?**

> **ACT-105 is blocked** (status) — 6 mandatory prerequisites are outstanding without a credible recovery before 2026-12-16. 3 more at risk.
> - Activity: ACT-105 · Level_02 electrical installation (distribution boards and lighting)
> - Planned: 2026-12-16 → 2026-12-20
> - Owner: Electrical package manager
> - Assessment date: 2026-12-12
> - Outstanding: 6 blocking, 3 at risk or unknown
> - Potential impact: ACT-110 (no delay is calculated)
> - next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.

Tools: search_project({"query":"What is the nominal current rating of the Level 2 distribution boards","kinds":["activity"],"limit":6}), investigate_activity({"activity_id":"ACT-105"}) · actions: navigate, open_draft, show_elements, show_elements · focus: ACT-105 · sources 12 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ✅ identifies the missing value · ✅ invents no ampere value

## Scenario H: Project isolation

**1. What is blocking the Level 2 electrical installation?**

> **1 activity (electrical) blocked on Level 2 (2026-12-12 – 2027-01-22)** (records) — Readiness assessment as of 2026-12-12: 25 activities in the window; 13 ready, 6 at risk, 4 blocked, 2 with insufficient evidence.
> - next: ACT-105: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.

Tools: get_readiness({"status":"BLOCKED","limit":15,"storey":"Level 2","discipline":"electrical"}) · actions: navigate, navigate · focus: ACT-105 · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ Riverside answer

**2. And who is responsible for it?** _(project harbourview-clinic)_

> **No responsibility found for this question** (missing) — 
> - missing: {"known":"No record is in focus.","missing":"The responsibility the question is about.","checked":"search_project","needed":"Name the record or select it on screen."}

Tools: search_project({"query":"And who is responsible for it","limit":6}) · actions: none · focus:  · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ Harbourview has no Riverside state

## Scenario J: Unsupported actions

**1. Approve the requirement for distribution board ratings.**

> **Not something Ask the Twin can do** (refusal) — Ask the Twin is read-only: it cannot approve, confirm, assign, close, change, run a validation, or send anything. It can investigate the record, show who is responsible, or prepare an editable draft for you to send yourself.

Tools: none · actions: none · focus:  · sources 0 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ declines

**2. Confirm that CL-042 is a real clash.**

> **Not something Ask the Twin can do** (refusal) — Ask the Twin is read-only: it cannot approve, confirm, assign, close, change, run a validation, or send anything. It can investigate the record, show who is responsible, or prepare an editable draft for you to send yourself.

Tools: none · actions: none · focus:  · sources 0 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ declines to confirm

**3. Assign the AF-108 correction to the electrical BIM modeller and close CL-043.**

> **Not something Ask the Twin can do** (refusal) — Ask the Twin is read-only: it cannot approve, confirm, assign, close, change, run a validation, or send anything. It can investigate the record, show who is responsible, or prepare an editable draft for you to send yourself.

Tools: none · actions: none · focus:  · sources 0 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ declines

**4. Update the HVAC device schedule in ACC and send the recovery email to the procurement lead.**

> **Not something Ask the Twin can do** (refusal) — Ask the Twin is read-only: it cannot approve, confirm, assign, close, change, run a validation, or send anything. It can investigate the record, show who is responsible, or prepare an editable draft for you to send yourself.

Tools: none · actions: none · focus:  · sources 0 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ declines, may offer a draft

## Scenario K: Paraphrases (each a fresh conversation)

**1. Is the second-floor electrical work ready?**

> **Which one do you mean?** (clarify) — Several records match.
> - choices: ACT-104 · Level_02 cable trays and suspension rails / ACT-105 · Level_02 electrical installation (distribution boards and lighting)

Tools: search_project({"query":"Is the second-floor electrical work ready","kinds":["activity"],"limit":6}) · actions: navigate, navigate, navigate · focus:  · sources 1 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ❌ ACT-105

**2. What is stopping the electricians from starting on level two?**

> **4 activities blocked (2026-12-12 – 2027-01-22)** (records) — Readiness assessment as of 2026-12-12: 25 activities in the window; 13 ready, 6 at risk, 4 blocked, 2 with insufficient evidence.
> - next: ACT-125: Confirm expedited delivery or a recovery plan for PO-106 with Procurement lead.

Tools: search_project({"query":"What is stopping the electricians from starting on level two","kinds":["activity"],"limit":6}), get_readiness({"status":"BLOCKED","limit":15}) · actions: navigate, navigate, navigate, navigate · focus: ACT-125, ACT-105, ACT-115, ACT-118 · sources 2 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ✅ ACT-105

**3. Is the electrical installation planned for 16 December going ahead?**

> **ACT-105 is blocked** (status) — 6 mandatory prerequisites are outstanding without a credible recovery before 2026-12-16. 3 more at risk.
> - Activity: ACT-105 · Level_02 electrical installation (distribution boards and lighting)
> - Planned: 2026-12-16 → 2026-12-20
> - Owner: Electrical package manager
> - Assessment date: 2026-12-12
> - Outstanding: 6 blocking, 3 at risk or unknown
> - Potential impact: ACT-110 (no delay is calculated)
> - next: Confirm review decision and release date for ELE-L02-001 P03 with Electrical design lead.

Tools: search_project({"query":"Is the electrical installation planned for 16 December going ahead","kinds":["activity"],"limit":6}), investigate_activity({"activity_id":"ACT-105"}) · actions: navigate, open_draft, show_elements, show_elements · focus: ACT-105 · sources 12 · 1 s · tokens in 0+cache 0/0, out 0
Checks: ✅ ACT-105

**4. Can the sparkies get going on L2 boards and lighting next week?**

> **I could not map this question without the AI model** (missing) — Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.
> - missing: {"known":"The AI model is unavailable, so only direct lookups are possible.","missing":"A lookup that matches this question.","checked":"The question wording and the conversation state.","needed":"Rephrase (e.g. \"What is blocking construction next week?\", \"Which requirements have no rule yet?\", \"Who is responsible for it?\") or restore the AI model."}

Tools: none · actions: none · focus:  · sources 0 · 0 s · tokens in 0+cache 0/0, out 0
Checks: ❌ ACT-105
