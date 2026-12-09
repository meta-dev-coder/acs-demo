# Ask the Twin — capability matrix (Phase 5.2)

Every Project Intelligence screen and backend service, and whether Ask the Twin can use it. "Before" is the Phase 5.1 state; "Now" is after Phase 5.2.

**Classification**
- **Fully supported**: a read-only tool returns it with evidence, for any project that has the data.
- **Partially supported**: some of it is reachable, with the gap stated.
- **Not exposed**: the platform has it, but Ask the Twin does not use it yet.
- **Unsupported**: the platform does not have it, so the assistant says so.
- **Manual review**: it needs a person's decision (approve, confirm, validate). Ask the Twin never makes that decision.

**Evidence types** — R: imported register (file and row). D: ACC document (name, version, page, section or row). M: IFC model data. C: computed (engine). K: knowledge graph relationship, with its validation state.

**Permissions** — Every tool runs server-side, scoped to the active project. Contacts, restricted requirements and restricted schedules are returned only with configuration rights.

## Construction readiness

| Capability | Existing implementation | Tool | Before | Now | Evidence | Limitations | Any project |
|---|---|---|---|---|---|---|---|
| Readiness assessment (status, counts, horizon) | `assessReadiness` (Overview, Look-ahead) | `get_readiness` | Fully | Fully | C, R | — | yes |
| Filters: discipline, storey, package, prerequisite kind, forecast-late | engine output | `get_readiness` | discipline only | Fully | C | storey matched by name or level number | yes |
| Planned-start date range | the same engine with a custom window | `get_readiness` (start_from / start_to) | — | Fully | C | — | yes |
| Readiness history and trends | none (computed on demand) | — | Unsupported | Unsupported (stated in every readiness result) | — | no snapshots are stored | — |
| Activity investigation (prerequisites, gates, recovery, owner, impact) | Investigation screen, knowledge `blockerContext` | `investigate_activity` | Fully | Fully | C, R, K | successors are potential impact only; no delay is calculated | yes |
| Model mapping of an activity | `mappingSummary` | `investigate_activity`, `get_data_quality` | Partially | Fully | M | Riverside · VTT has no confirmed mappings | yes |

## Role workspace

| Capability | Existing implementation | Tool | Before | Now | Evidence | Limitations | Any project |
|---|---|---|---|---|---|---|---|
| Priorities, overdue, upcoming | workspace projection | `get_role_priorities` | Fully | Fully | C, R | — | yes |
| Waiting for others / waiting on me | `waitingViews` | `get_role_priorities` | Fully | Fully | K, R | — | yes |
| Perspective ↔ project-role mapping | persona mapping service | `get_governance` (persona_mappings) | Not exposed | Fully (read) | project settings | changing a mapping is an admin action (Manual review) | yes |

## Coordination and model quality

| Capability | Existing implementation | Tool | Before | Now | Evidence | Limitations | Any project |
|---|---|---|---|---|---|---|---|
| Coordination findings: geometry state vs review state | `coordinationState` | `get_coordination_findings` | Fully | Fully, plus discipline, model and stale filters and counts by review state | C, R | — | yes |
| Show the elements of a finding in the model | `highlightFor` (confirmed elements only) | the finding's highlight action | Fully | Fully | M | only confirmed elements | yes |
| Model findings (Model Audit register and findings from approved rules) | records of kind `auditFinding`, `requirements.derived` | `get_model_findings` (new) | Not exposed (search only) | Fully: unresolved / cleared / superseded / stale | R, C | superseded = a later reconciliation replaced it; never an active defect | yes |
| Running clash detection | offline (VTT evidence) | — | Unsupported | Unsupported | — | compute and write; not a chat action | — |
| Modelling tasks, model corrections | registers | `search_project`, `get_record_evidence`, workspace | Partially | Partially | R | no dedicated list tool | yes |

## Requirement Intelligence

| Capability | Existing implementation | Tool | Before | Now | Evidence | Limitations | Any project |
|---|---|---|---|---|---|---|---|
| Requirement statements (clause, text, type, location, entities, information, criteria, review status, capability) | requirement store | `get_requirements` (new) | Not exposed (search only) | Fully | D | restricted statements need rights | yes |
| Rule coverage (approved / draft / none / manual review) | requirement store, rules | `get_requirements` (coverage) | Not exposed | Fully | D, C | — | yes |
| Rules and versions (approved, draft, superseded, decided by / at) | rule store | `get_validation_results`, `get_governance` (decisions) | Not exposed | Fully (read) | C | — | yes |
| Latest authoritative results, stale results | `latestResults`, `staleness` | `get_validation_results` | Not exposed | Fully | C | — | yes |
| Failed elements: expected vs actual | `rq_results` | `get_validation_results` (failed_elements) | Not exposed | Fully, paged, with select-in-model actions | C, M | — | yes |
| Run history | rule runs | `get_validation_results` (run_history) | Not exposed | Fully | C | — | yes |
| Approving, editing or running rules | Requirements screens (admin) | — | Manual review | Manual review (refused) | — | never from chat | — |

## Equipment Intelligence

| Capability | Existing implementation | Tool | Before | Now | Evidence | Limitations | Any project |
|---|---|---|---|---|---|---|---|
| Register: one row per item across schedules | equipment `register` | `get_equipment` (register) (new) | Not exposed (search only) | Fully | D | — | yes |
| One item: every schedule row, values and units, cross-document conflicts | equipment `profile` | `get_equipment` (profile) | Not exposed | Fully | D | — | yes |
| Gaps against approved rules vs observations | equipment `gaps` | `get_equipment` (gaps) | Not exposed | Fully | D, C | — | yes |
| Totals (sum of one property) | none: deterministic code added in the tool | `get_equipment` (sum) | Unsupported | Fully: one unit, coverage stated, conflicts excluded | D | only values the extractor normalised | yes |
| Schedule vs IFC model comparison | `compareRecords` (in the profile) | `get_equipment` (profile) | Not exposed | Partially | D, M | only for confirmed matches with an approved property mapping | yes |
| Technical properties available | schedule rows | `get_equipment` (register, `properties`) | Not exposed | Fully | D | — | yes |
| Approving templates, mappings, links, matches | Equipment screens (admin) | — | Manual review | Manual review (shown, never changed) | — | — | — |

## Document Intelligence

| Capability | Existing implementation | Tool | Before | Now | Evidence | Limitations | Any project |
|---|---|---|---|---|---|---|---|
| ACC document inventory (type, folder, CDE state, version) | ACC inventory (cached) | `search_documents` (inventory) (new) | Partially (search only) | Fully | D | the last synced copy, not live | yes (linked projects) |
| Content search with excerpt and location | text the engines already extracted: knowledge evidence, requirement statements, equipment rows, reconciled VTT pages | `search_documents` (search) | Unsupported | Partially | D | only documents an engine processed (Riverside · VTT: 17 of 72); others are metadata only and the answer says so | yes |
| One document: metadata, processed versions, change lists, content | the same stores | `get_document` (new) | Unsupported | Partially | D | no on-demand parsing; no text diff between versions | yes |

## Information delivery

| Capability | Existing implementation | Tool | Before | Now | Evidence | Limitations | Any project |
|---|---|---|---|---|---|---|---|
| MIDP / TIDP deliverables: state, progress, due and site-need dates, reviews, ACC file | `context().delivery` (`deliveryState`, `deliveryProgress`) | `get_information_delivery` (new) | Partially (via readiness) | Fully | R, D | — | yes |
| Submitted vs reviewed vs accepted | `deliveryState` | `get_information_delivery` | Partially | Fully | R | — | yes |
| Acknowledgements, superseded revisions | review records | `get_information_delivery` (status filters) | Not exposed | Fully | R | — | yes |
| Deliverables affecting upcoming work | `relatedActivities` | `get_information_delivery` (affects_activities) | Partially | Fully | C, R | — | yes |
| Information exchanges (interface matrix) | knowledge `depends_on` relations, waiting views | `trace_dependencies`, `get_role_priorities` | Partially | Partially | K | no separate exchange register | yes |

## Dependencies and knowledge

| Capability | Existing implementation | Tool | Before | Now | Evidence | Limitations | Any project |
|---|---|---|---|---|---|---|---|
| Upstream / downstream traversal | `dependencyEdges`, `traverse` | `trace_dependencies` (new) | Not exposed | Fully: depth ≤ 6, cycle-safe, validation state on every edge | K, R | unconfirmed edges are shown as unconfirmed and never change readiness | yes |
| Responsibilities, providers, receivers, escalation | `resolveRecord`, `roleProfile` | `get_responsibilities` | Fully | Fully | K | contacts need rights | yes |
| Communication / escalation procedures | knowledge `rule` nodes | `get_governance` (procedures) | Partially | Fully | D | — | yes |
| Project roles and people | `projectRoleNames`, `peopleFor` | `get_governance` (roles) | Partially | Fully | K, D | — | yes |
| Pending validations (AI relationships, memberships, aliases) | knowledge queue | `get_data_quality` (counts) | Not exposed | Partially | K | counts only, not the item list; nothing is ever confirmed from chat | yes |
| Location aliases | `locationAliases` | `query_model` uses validated ones only | Not exposed | Partially | K | proposed aliases are not listed | yes |
| Decisions log | rules, equipment and knowledge decisions | `get_governance` (decisions) | Not exposed | Fully (read) | stored decisions | test approvals are shown as recorded | yes |

## Models

| Capability | Existing implementation | Tool | Before | Now | Evidence | Limitations | Any project |
|---|---|---|---|---|---|---|---|
| One element: class, storey, properties, records that cite it | model store | `describe_model_element` | Fully | Fully | M | — | yes |
| Element counts by model, class, storey | converted model indexes | `query_model` (new) | Unsupported | Fully | M | index counts cover elements with geometry; the tool says so | yes |
| Property present / missing / equal / contains | model metadata | `query_model` (property) | Unsupported | Fully | M | first query of a large model loads its metadata (~0.9 s, then cached) | yes |
| Storey resolution | model storeys, validated aliases | `query_model` | — | Partially | M | models whose storeys differ (Level_02 vs 02_Kerros) are reported, not assumed equal | yes |
| Viewer visibility | viewer state | — | Unsupported | Unsupported (stated) | — | — | — |
| Model versions vs ACC | model indexes, inventory | `get_versions` (new) | Not exposed | Fully | M, D | — | yes |
| Geometry comparison between versions | none | — | Unsupported | Unsupported (stated) | — | — | — |

## Data quality, evidence, drafts, configuration

| Capability | Existing implementation | Tool | Before | Now | Evidence | Limitations | Any project |
|---|---|---|---|---|---|---|---|
| Record evidence and provenance, ACC document link, currency | workspace item, record metadata | `get_record_evidence` | Fully | Fully | R, D | — | yes |
| Data quality summary (provenance, mappings, relationships, requirements, equipment, documents) | the stores | `get_data_quality` (new) | Not exposed | Fully | all | — | yes |
| Stale results (model or rule changed) | `staleness` (findings and rule runs) | `get_versions` (stale_results), the finding tools | Not exposed | Fully | C | — | yes |
| Communication drafts (never sent) | draft builder | `prepare_draft` | Fully | Fully | K | recipients only from documented roles | yes |
| Sending e-mail, assigning, closing, approving | — | — | Unsupported | Unsupported (refused) | — | by design | — |
| Reports (coordination, documents) | Reports screens | — | Not exposed | Not exposed | — | Phase 5.4 | — |
| Reconciliation detail (admin) | `reconciliationView` | `get_data_quality` (summary) | Not exposed | Partially | R, D | admin detail not exposed | VTT only |
| Settings, setup, data loading | admin screens | — | Not exposed | Not exposed (configuration) | — | — | — |
