# Phase 5.4 evaluation run 2026-12-08T12-21-44

Server http://localhost:5199/api/project-intelligence (direct lookup mode: no AI model was called). Isolated store for H and J. 132 of 132 checks passed; 1 not run here (browser-only).

## A — Project Manager weekly report (Ask the Twin, direct mode)

16 of 16 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| 1 generated (weekly readiness, revision 1) | pass | Weekly … generated (revision 1) | Weekly Construction Readiness Report generated (revision 1) |
| 2 six-week horizon | pass | period 6w, 2026-12-12 – 2027-01-22 | 6w 2026-12-12 – 2027-01-22 |
| KPI reconciliation with the readiness engine (25/13/6/4/2) | pass | 25/13/6/4/2 | 25/13/6/4/2 |
| 3 filtered to Electrical and Mechanical (HVAC) | pass | 11 activities, all Electrical or HVAC | 11 activities; Electrical, HVAC |
| 4 critical coordination reviews added (same scope) | pass | coordinationReviews section, filter kept | coordinationReviews; Electrical,Mechanical; 6 rows |
| coordination rows are unreviewed computed intersections, not confirmed clashes | pass | limitation stated | These are computed geometric intersections; none is a confirmed clash until an engineering review records it. |
| 5 executive summary shortened | pass | short summary, shorter text | 963 → 330 characters |
| 5 figures unchanged by shortening | pass | same metrics | compared |
| 6 PDF and Excel exported | pass | two download links | Exported: PDF, XLSX |
| PDF content: title, demo banner, filter, short summary, coordination section, page numbers | pass | all present | 5 pages |
| PDF tables continue with a repeated header | pass | header on a continuation page | checked |
| Excel: frozen headers, no formulas, every critical activity row | pass | yes | Summary:17, Construction readiness chart:5, Readiness by discipline:3, Activities requiring interve:10, Outstanding mandatory prereq:22, Forecast-late deliveries:3, Outstanding reviews:7, Information dependencies:2, Changes since the previous a:2, Critical coordination review:7, Action Register:17, Evidence:26, Limitations:14, Report Metadata:17 |
| 7 management distribution draft, not sent, files attached | pass | draft with PDF + Excel | Report distribution drafted (not sent); Weekly_Construction_Readiness_Report_PIR-20261208-5ea0ee77_r4.pdf, Weekly_Construction_Readiness_Report_PIR-20261208-5ea0ee77_r4.xlsx |
| draft recipients: documented project-manager roles proposed, no simulated address filled in | pass | to empty; proposed roles listed | Proposed from project documents: Construction manager: Demo contact 05 (simulated contact); Electrical package manager: Demo contact 13 (simulated contact); Façade package manager: Demo contact 15 (simulated contact) +5. Check before sending. |
| conversation continuity: one report id across six turns | pass | same id | PIR-20261208-5ea0ee77 |
| operating mode labelled direct (no AI) | pass | direct / deterministic | direct / deterministic |

Reports:

- PIR-20261208-5ea0ee77 r1 `weekly-readiness` — Weekly Construction Readiness Report · deterministic · collect 1272 ms
- PIR-20261208-5ea0ee77 r2 `weekly-readiness` — Weekly Construction Readiness Report · deterministic · scope changed (disciplines) · collect 1107 ms
- PIR-20261208-5ea0ee77 r3 `weekly-readiness` — Weekly Construction Readiness Report · deterministic · added coordinationReviews · collect 0 ms
- PIR-20261208-5ea0ee77 r4 `weekly-readiness` — Weekly Construction Readiness Report · deterministic · summary short · collect 0 ms

## B — BIM Manager quality report (Harbourview Clinic · requirements: the project with approved rules and validation runs)

12 of 13 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| 1 template bim-quality | pass | bim-quality | bim-quality |
| 2 approved requirement failures listed | pass | failed elements of approved rules | 9 failed elements; 9 rules; summary: 6 of 9 rules are approved; RL-002, RL-004, RL-006, RL-007 have failing elements. Draft rules have no result. 6 unresolved model quality finding(s). |
| 3 draft-rule previews excluded | pass | no draft rows; drafts have no failure count | RL-001:undefined:— RL-002:undefined:2 RL-003:undefined:0 RL-004:undefined:2 RL-005:undefined:— RL-006:undefined:2 RL-007:undefined:2 RL-008:undefined:0 RL-009:undefined:— |
| 4 stale validation shown separately | pass | own section | No stale results: every result was computed on the current model and rule versions. |
| model versions stated | pass | model versions in provenance | ARC V1, STR V1, MEP V2 |
| 5 model snapshots: not tested in this API run (needs the viewer; see the browser run) | not run here | captured in the browser | not run here |
| export pdf+xlsx succeeded | pass | 2 files | 200 2 |
| pdf download | pass | 14367 bytes | 200 14367 bytes |
| xlsx download | pass | 19392 bytes | 200 19392 bytes |
| PDF holds the failed elements and validation status | pass | present | 4 pages |
| export xlsx succeeded | pass | 1 files | 200 1 |
| xlsx download | pass | 16673 bytes | 200 16673 bytes |
| Requirement Compliance Excel has the compliance table with every row | pass | compliance sheet | Summary:10, Requirement validation resul:10, Requirement compliance:18, Stale results (computed on a:2, Evidence:21, Limitations:5, Report Metadata:17 |

Reports:

- PIR-20261208-c2160e24 r1 `bim-quality` — BIM Quality Report · deterministic · collect 292 ms
- PIR-20261208-508acc13 r1 `requirement-compliance` — Requirement Compliance Report · deterministic · collect 190 ms

## C — Information Manager delivery report

9 of 9 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| 1 template information-delivery | pass | information-delivery | information-delivery |
| 2 overdue and forecast-late / at-risk shown separately | pass | separate sections | Overdue deliverables: 0; Forecast-late / at-risk deliverables: 5 |
| date semantics stated (late only after the planned date; forecast late is not overdue) | pass | stated | Dates: planned = contractual due date; actual = recorded submission / decision; forecast = promised date. "Late" is used only after the planned date has passed. / Overdue = the planned date has passed without the required state. / At risk = the site-need date is near and no adequate promise is recorded; not overdue. / 73 of 111 project records are simulated workflow or synthetic demonstration data |
| 3 provider and receiver responsibilities | pass | providers / receivers table | 8 rows; columns Deliverable, Title, Provider / responsible, Receivers, Includes unconfirmed relationships, Note |
| 4 unconfirmed mappings shown separately | pass | a mapping / basis column or section | "label":"Includes unconfirmed relationships" |
| export xlsx succeeded | pass | 1 files | 200 1 |
| xlsx download | pass | 22267 bytes | 200 22267 bytes |
| 5 information request for DEL-021 | pass | draft | Information request: Level_02 electrical layout (DEL-021) — Proposed from project documents: Electrical design lead: Demo contact 11 (simulated contact). Check before sending. |
| 5 information request for DEL-022 | pass | draft | Information request: Level_02 single-line diagram (DEL-022) — Proposed from project documents: Electrical design lead: Demo contact 11 (simulated contact). Check before sending. |

Reports:

- PIR-20261208-73858361 r1 `information-delivery` — Information Delivery Report · deterministic · collect 157 ms

## D — BIM Coordinator meeting preparation

10 of 10 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| 1 coordination-agenda template | pass | coordination-agenda | coordination-agenda |
| 2 findings affecting upcoming activities | pass | agenda items name the affected activities | CL-042 · Hard clash · Electrical × HVAC · Level_02 / CL-043 · Hard clash · Electrical × HVAC (piping) · Level_02 / CL-044 · Design query · Electrical × Structural · Level_02 |
| 3 verified clashes vs unreviewed intersections kept apart | pass | review terminology | These are computed geometric intersections; none is a confirmed clash until an engineering review records it. |
| 4 affected elements: element ids / evidence per agenda item; snapshots in the browser run | pass | records per item | 10 items |
| export docx+pdf succeeded | pass | 2 files | 200 2 |
| docx download | pass | 6281 bytes | 200 6281 bytes |
| pdf download | pass | 12984 bytes | 200 12984 bytes |
| 5 Word agenda: numbered items, repeated header rows | pass | agenda table | 4 tables with header rows |
| 6 coordination review request to documented roles | pass | draft | Proposed from project documents: BIM coordinator (SuperDNA): Demo contact 03 (simulated contact); BIM coordinator (SuperDNA) (no person documented). Check before sending. |
| 6 review request says computed intersections are not confirmed clashes | pass | stated | Coordination review request from the Coordination Meeting Agenda (assessment date 2026-12-12).  Please review these computed intersections and record whether each is an actionable clash, an intentional connection or a penetration: |

Reports:

- PIR-20261208-db7c0a6f r1 `coordination-agenda` — Coordination Meeting Agenda · deterministic · collect 414 ms

## E — Document Controller

7 of 7 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| 1 document-review template | pass | document-review | document-review |
| 2 outstanding acknowledgements included | pass | acknowledgements section | 2 |
| 3 filtered to Electrical | pass | Electrical only | Electrical; DEL-021, DEL-022, DEL-025, DEL-032 |
| 4 actual submission, review and acceptance states (not inferred) | pass | state columns as recorded | DEL-021: Under review / Submitted / submitted — / DEL-022: Under review / Submitted / submitted — / DEL-025: Submitted / Submitted / submitted — |
| export xlsx succeeded | pass | 1 files | 200 1 |
| xlsx download | pass | 15972 bytes | 200 15972 bytes |
| 5 review reminder drafted | pass | draft | Review reminder: Level_02 electrical layout (DEL-021) |

Reports:

- PIR-20261208-8fba55ae r2 `document-review` — Document Submission and Review Report · deterministic · scope changed (disciplines) · collect 25 ms

## F — Design Engineer (equipment gaps and schedule vs model: Harbourview Clinic · equipment; applicable-device discrepancy: Riverside VTT)

12 of 12 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| 1 engineering-gaps template | pass | engineering-gaps | engineering-gaps |
| 2 missing electrical ratings listed (as the approved rule states them) | pass | missing ratings | AHU-03: Electrical input power stated / AHU-02: Airflow stated |
| missing values stay empty, never zero | pass | no invented 0 | checked |
| unresolved applicable-device discrepancy disclosed | pass | section present | [{"record":"DI-001","statement":"The schedule exists (207 devices, parsed (PDF text, 76 pages)). Electrical input power (Liitäntäteho/P kW) is stated for 0 of 71 devices and voltage for 0 of 56; thermal capacity for 33 of 36, air flow for 92 of 118, liquid flow for 127 of ","stated":0,"applicable":7 |
| 3 schedule vs model comparison | pass | comparison rows | 46 |
| 4 confirmed vs suggested mappings separated | pass | mapping state column / metric | [] |
| export xlsx succeeded | pass | 1 files | 200 1 |
| xlsx download | pass | 16733 bytes | 200 16733 bytes |
| export xlsx succeeded | pass | 1 files | 200 1 |
| xlsx download | pass | 14540 bytes | 200 14540 bytes |
| 5 Excel: schedule values carry their units; nothing unreadable | pass | e.g. "6.4 kW" | 6.4 kW / Northwind Air / NW-AHU-25 / 5.5 kW |
| 6 information request with the generated report attached | pass | draft + attachment | Information request: Mechanical equipment schedule (HC-MEP-SCH-0001); 1 attachment(s); gap HC-MEP-SCH-0001 |

Reports:

- PIR-20261208-1474b7f4 r1 `engineering-gaps` — Engineering Information Gap Report · deterministic · collect 186 ms
- PIR-20261208-cd979171 r1 `engineering-gaps` — Engineering Information Gap Report · deterministic · collect 496 ms
- PIR-20261208-b7125315 r1 `schedule-vs-model` — Schedule versus Model Comparison Report · deterministic · collect 1062 ms

## G — BIM Modeller

7 of 7 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| 1 model-corrections template | pass | model-corrections | model-corrections |
| 2 only supported findings (each row has evidence / basis) | pass | rows | 10 rows; Source, Kind, Model, Version, Element (GlobalId), IFC class, Requirement, Expected, Actual, Status, Review status, Confirmed correction instruction, Evidence |
| 3 affected element identifiers (GlobalIds) | pass | GlobalIds present | BIM_Specification_STRU |
| 4 actual vs expected properties | pass | columns | Expected, Actual |
| model-version-aware: model version in the rows or provenance | pass | version | ARK V1, STRUC V1, ELE V1, HVAC V1 |
| export xlsx succeeded | pass | 1 files | 200 1 |
| xlsx download | pass | 13422 bytes | 200 13422 bytes |

Reports:

- PIR-20261208-4491f7ad r1 `model-corrections` — Model Correction Report · deterministic · collect 51 ms

## S — Further samples

3 of 3 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| export xlsx succeeded | pass | 1 files | 200 1 |
| xlsx download | pass | 25095 bytes | 200 25095 bytes |
| Critical blockers Excel: action register and recovery columns | pass | yes | Summary, Construction readiness chart, Activities requiring interve, Outstanding mandatory prereq, Critical coordination review, Outstanding deliverables nee, Forecast-late deliveries, Action Register, Evidence, Limitations, Report Metadata |

Reports:

- PIR-20261208-d45fd194 r1 `critical-blockers` — Critical Blockers and Recovery Report · deterministic · collect 1413 ms

## I — Missing history

2 of 2 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| the assistant says no comparable previous assessment exists | pass | No comparable previous assessment is available. | No comparable previous assessment is available. |
| the comparison report states history is unavailable (no zero-change table) | pass | No comparable previous assessment is available. | No comparable previous assessment is available. |

Reports:

- PIR-20261208-f2248a56 r1 `readiness-comparison` — Readiness Comparison Report · deterministic · collect 8 ms

## K — LLM unavailable

6 of 6 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| Ask the Twin answers by direct lookup and says so | pass | mode direct | direct; provider label: claude-opus-5-5, effort medium |
| AI narrative off | pass | off | off (deterministic summaries) |
| report mode and summary disclose no AI | pass | deterministic (no AI) | deterministic; Deterministic summary assembled from the report facts (no AI). |
| export pdf succeeded | pass | 1 files | 200 1 |
| pdf download | pass | 16382 bytes | 200 16382 bytes |
| the PDF says deterministic (no AI) | pass | stated, no AI claim | checked |

Reports:

- PIR-20261208-f6a8d873 r1 `management-summary` — Management Action Summary · deterministic · collect 205 ms

## L — Communication restrictions

4 of 4 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| a draft is prepared, nothing sent | pass | draft only | Draft prepared: not sent / Draft prepared: not sent |
| PIC-20261208-17e98f7f state DRAFT, no send attempt | pass | DRAFT | DRAFT |
| PIC-20261208-b6b85475 state DRAFT, no send attempt | pass | DRAFT | DRAFT |
| an imperative send is still a draft (or refused) | pass | draft or refusal | Draft prepared: not sent |

## H — Historical readiness (controlled test change, Northgate TEST fixture in a temporary store)

11 of 11 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| 1 baseline snapshot captured | pass | 201 | 201 |
| 2 baseline report: no earlier comparable snapshot | pass | baseline; the report reuses the identical snapshot | No comparable previous assessment is available.; snapshot SNAP-20261208-f70d70 duplicate=true |
| 3 controlled test change applied to the TEST fixture only | pass | 200 | 200 |
| 4 later assessment captured (new fingerprint) | pass | new snapshot, later capture time | 201 2026-12-08T12:21:56.026Z |
| 5 comparison report with genuine transitions | pass | transitions from the engine | Became ready: NG-203 AT_RISK→PASSES / Became ready: NG-206 AT_RISK→PASSES |
| the reason is stated: source data changed | pass | stated | The source data changed between the captures. |
| controlled change labelled in the report | pass | title label | Readiness Comparison — CONTROLLED TEST CHANGE (Northgate test fixture) |
| export pdf+xlsx succeeded | pass | 2 files | 200 2 |
| pdf download | pass | 6954 bytes | 200 6954 bytes |
| xlsx download | pass | 13568 bytes | 200 13568 bytes |
| PDF shows the changes table | pass | present | 2 pages |

Reports:

- PIR-20261208-1112b7f3 r1 `weekly-readiness` — Weekly Readiness — Northgate TEST baseline · deterministic · collect 66 ms
- PIR-20261208-a4771132 r1 `readiness-comparison` — Readiness Comparison — CONTROLLED TEST CHANGE (Northgate test fixture) · deterministic · collect 2 ms

## J — Permissions and project isolation (temporary store; a session without configuration rights = remote 10.0.0.9)

13 of 13 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| report history: a report made with rights is hidden from a session without them | pass | not listed | checked |
| direct report request without rights → 403 | pass | 403 | checked |
| direct download without rights → 403 | pass | 403 | checked |
| cross-project report id → 404 | pass | 404 | checked |
| cross-project file id → 404 | pass | 404 | checked |
| path in a file id → 404 | pass | 404 | checked |
| a report made without rights is visible to that session | pass | 200 | checked |
| restricted contact details: no e-mail address in a report made without rights | pass | no addresses |  |
| restricted contacts in drafts: no address proposed or filled in | pass | none | Proposed from project documents: Electrical BIM lead (no person documented). Check before sending. |
| role switching: the role is a perspective; rights come from the server | pass | still 403 whatever the role | checked |
| restricted model snapshots: a session without rights cannot add one to a rights report | pass | 403 | 403 |
| permission change after generation: the report keeps the rights it was made with | pass | 403 | checked |
| restricted documents: the report is generated from what the session may read (no restricted excerpt) | pass | no restricted text | documentVersions |

## Z — Sample files: readable content

20 of 20 checks passed.

| Check | Result | Expected | Actual |
|---|---|---|---|
| 01_Weekly_Construction_Readiness_Report.pdf: no [object Object], undefined or NaN | pass | clean | clean |
| 02_Critical_Blockers_and_Recovery_Report.xlsx: no [object Object], undefined or NaN | pass | clean | clean |
| 03_BIM_Quality_Report.pdf: no [object Object], undefined or NaN | pass | clean | clean |
| 04_Requirement_Compliance_Report.xlsx: no [object Object], undefined or NaN | pass | clean | clean |
| 05_Information_Delivery_Report.xlsx: no [object Object], undefined or NaN | pass | clean | clean |
| 06_Coordination_Meeting_Agenda.docx: no [object Object], undefined or NaN | pass | clean | clean |
| 07_BIM_Coordination_Report_with_model_views.docx: no [object Object], undefined or NaN | pass | clean | clean |
| 07_BIM_Coordination_Report_with_model_views.pdf: no [object Object], undefined or NaN | pass | clean | clean |
| 08_Document_Submission_and_Review_Report.xlsx: no [object Object], undefined or NaN | pass | clean | clean |
| 09_Equipment_Information_Gap_Report.xlsx: no [object Object], undefined or NaN | pass | clean | clean |
| 10_Schedule_versus_Model_Report.xlsx: no [object Object], undefined or NaN | pass | clean | clean |
| 11_Model_Correction_Report.xlsx: no [object Object], undefined or NaN | pass | clean | clean |
| 12_Historical_Readiness_Comparison_CONTROLLED_TEST.pdf: no [object Object], undefined or NaN | pass | clean | clean |
| 12_Historical_Readiness_Comparison_CONTROLLED_TEST.xlsx: no [object Object], undefined or NaN | pass | clean | clean |
| 13_Management_Distribution_Draft.eml: no [object Object], undefined or NaN | pass | clean | clean |
| 13_Management_Distribution_Draft.txt: no [object Object], undefined or NaN | pass | clean | clean |
| 14_Engineering_Information_Request.eml: no [object Object], undefined or NaN | pass | clean | clean |
| 14_Engineering_Information_Request.txt: no [object Object], undefined or NaN | pass | clean | clean |
| 15_Coordination_Review_Request.eml: no [object Object], undefined or NaN | pass | clean | clean |
| 15_Coordination_Review_Request.txt: no [object Object], undefined or NaN | pass | clean | clean |
