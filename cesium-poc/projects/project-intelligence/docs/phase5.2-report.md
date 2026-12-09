# Phase 5.2: Ask the Twin, complete BIM intelligence toolset

**Status.** The implementation is complete and tested. Nothing is committed or deployed.

**Live AI-model evaluation not run.** The Anthropic account behind `ASK_TWIN_ANTHROPIC_SECRET_NAME` still has no credit (checked again on 8 Dec 2026). Every evaluation below therefore ran in **direct lookup mode**: the same tools, but the question is routed by deterministic rules, not by the model.

**What this means for acceptance.** Criterion 12 ("live evaluation demonstrates actual conversational intelligence") is **not met yet**. The evaluation runner is ready to run against the model as soon as credit is restored; the command is in §12.

## 1. Summary

**What Ask the Twin can do now.** Twelve new read-only tools join the existing registry: 21 tools in all, behind the same validation, permissions and result contract. Together they reach these engines:
- requirements, rules and validation results (with failed elements, expected vs actual);
- equipment schedules, including deterministic totals with coverage;
- the content the engines have extracted from documents, with page / section / row;
- MIDP delivery and reviews;
- bounded dependency traversal;
- model element counts and property queries;
- model quality findings;
- versions and stale results;
- governance;
- data quality.

The readiness and coordination tools gained date-range, storey, package, prerequisite-kind, forecast-late, discipline, model and stale filters.

**Orchestration.** The orchestrator now has lookup budgets and returns a labelled partial answer instead of failing. Long lists are paged, and "show more" works in both modes. Every answer states what was checked.

**Phase 5.1 audit.** Four defects were found and fixed (§2), including one security defect: entity search exposed restricted requirement titles.

**Direct-mode evaluation (no AI model).**

| Question set | Questions | Fully correct | Notes |
|---|---|---|---|
| Main bank (written and tuned during development) | 122 | 100% | — |
| Brief's §26 / §27 mandatory questions, first untuned run | 74 | 73.0% | — |
| Brief's mandatory questions after generic fixes | 74 | 97.3% | 2 partial |
| Held-out paraphrases, first run | 24 | 83.3% | — |
| Held-out paraphrases after fixes | 24 | 100% | no longer held out |

- All six acceptance gates passed in every run except the held-out first run. That run tripped the fabricated-id gate because of a Phase 5.1 defect: help text containing a hardcoded Riverside record id, now fixed.
- The Riverside · VTT readiness baseline is unchanged: 25 activities, 13 passing, 6 at risk, 4 blocked, 2 insufficient evidence.

**Tests.**
- Project Intelligence unit tests: 159/159.
- Repository unit tests: 3372/3373. The one failure is the pre-existing I-595 `roadStructureData` test, untouched.
- Mocked end-to-end tests: 20/20.
- The build passes and lint is clean.

## 2. Phase 5.1 audit and the fixes made first

I re-read the 5.1 orchestrator, tool registry, state manager, direct mode, routes and UI. I also ran representative conversations in direct mode, because the model was unavailable. The live LLM evidence from 5.1 is limited to Scenario A and turns B1–B3 (14 turns, all checks passed); it could not be extended. The defects below are reported separately from the 5.2 work.

| # | Defect | Severity | Fix |
|---|---|---|---|
| A1 | `search_project` indexed **restricted** requirement statements for sessions without configuration rights: their titles could appear as candidates. | Security | The requirement filter applies the rights check, like equipment already did. Covered by a unit test. |
| A2 | Direct-mode help text had a hardcoded Riverside example ("Why is ACT-105 blocked?"), shown in every project. Direct mode also used Riverside id prefixes (`ACT-`, `CL-`, `DEL-`, `RL-`) to guess record kinds. | Project independence | The help text is generic. The record kind now comes from a project search or the record itself; no prefix rules remain. Found by the evaluation's fabricated-id gate. |
| A3 | The direct-mode write-request rule matched ordinary questions: "What **changed** in the latest version?" was refused as a write. | Correctness | Only imperative requests ("approve …", "can you close …", "please send …") are refused. Unit-tested both ways. |
| A4 | When the model used up its rounds without answering, the user got an error (`NO_ANSWER`). There was also no per-question lookup budget. | Reliability | Budgets: at most 6 lookups per round and 16 per question; extra calls are refused with a "budget reached" result. If the model still does not answer, the route answers with the direct lookups, labelled **Partial answer**. |

Also checked and found sound:
- project scoping of conversations (`project_id`, session);
- permission downgrade hiding of earlier turns;
- screen-context validation;
- action validation (only actions built from real records survive);
- draft builder use (never sent);
- prompt-injection handling (record text is data).

## 3. Existing capabilities reused (no new engines)

| Engine / service | Used by |
|---|---|
| Readiness assessment (`assessReadiness`, custom window via the existing context parameters) | `get_readiness`, `investigate_activity` |
| Workspace projection (priorities, waiting views, evidence currency) | `get_role_priorities`, `get_model_findings` |
| Knowledge graph (`dependencyEdges`, `traverse`, `resolveRecord`, `roleProfile`, `peopleFor`, procedures, decisions) | `trace_dependencies`, `get_responsibilities`, `get_governance` |
| Requirement Intelligence (`latestResults`, `activeRules`, `staleness`, `rq_results`) | `get_requirements`, `get_validation_results` |
| Equipment Intelligence (`register`, `profile`, `gaps`, `compareRecords`; now exported read-only as `registerFor` / `profileFor`) | `get_equipment` |
| Delivery reconciliation (`context().delivery`: `deliveryState`, `deliveryProgress`, file mapping) | `get_information_delivery` |
| Coordination status (`coordinationState`), finding staleness | `get_coordination_findings`, `get_versions` |
| Converted model indexes (classes, storeys, element-storey map) and model metadata | `query_model`, `get_versions` |
| ACC inventory (cached), knowledge evidence excerpts, requirement statements, equipment rows, reconciled VTT page text | `search_documents`, `get_document` |
| Draft builder | `prepare_draft` |

The facade (`askFacade` in `server/intelligence.mjs`) gained read-only accessors for these services. Nothing was copied.

## 4. Capability coverage matrix

See [phase5.2-capability-matrix.md](phase5.2-capability-matrix.md). It classifies every screen and service as fully supported, partially supported, not exposed, unsupported or manual review, with evidence type, permissions, limitations and project independence.

**Summary.**
- **Unsupported (stated, not invented):**
  - readiness history;
  - viewer visibility;
  - geometry comparison between versions;
  - document text diffs;
  - running validation or clash detection.
- **Manual review (never done from chat):**
  - approving or editing rules;
  - equipment mapping, link and match decisions;
  - knowledge validations and aliases;
  - perspective mappings.

## 5. New and extended tools

All tools are read-only and project-scoped. Every input is validated server-side against the tool's JSON schema; there is no SQL, file or URL tool. Each tool returns `{ result, evidence[], entities[], actions[] }`.

| Tool | New / extended | What it answers |
|---|---|---|
| `get_readiness` | extended | storey, package, prerequisite kind, forecast-late, planned-start range (the engine re-runs for that window); states that history is not stored |
| `get_coordination_findings` | extended | discipline, model and stale filters; counts by review state; stale reasons per finding |
| `get_requirements` | new | statements, capability, review status, rule coverage (approved / draft / none / manual), text search (statements containing the most of the words) |
| `get_validation_results` | new | summary of rules with versions and states, the latest authoritative run per approved rule, stale reasons, draft trial runs (not results), failed elements with expected vs actual (paged), run history |
| `get_equipment` | new | register, profile, gaps vs observations, sum, property coverage |
| `search_documents` | new | inventory; passage search with excerpt, version, location; grouped by document |
| `get_document` | new | one document: metadata, processed versions and change lists, newer ACC version not read, passages |
| `get_information_delivery` | new | deliverables with state, progress, reviews, acknowledgements, superseded revisions, ACC file, activities needing them |
| `trace_dependencies` | new | upstream / downstream, depth ≤ 6, cycle-safe, validation state per edge |
| `query_model` | new | deterministic counts by model / class / storey; property present / missing / equals / contains; paged element lists |
| `get_model_findings` | new | unresolved / cleared / superseded model findings with model, revision, expected vs actual, stale |
| `get_versions` | new | model versions vs ACC, processed document versions and change lists, stale results |
| `get_governance` | new | roles, procedures, perspective mappings, recorded decisions (with test-approval notes) |
| `get_data_quality` | new | provenance mix, mappings, relationship validation states, requirement review states, equipment mapping, documents with or without content |

**Equipment sums** run in code, never in the model:
- one unit (the extractor already normalised l/s and m³/h to m³/s);
- an item stated in several schedules is counted once when the values agree;
- conflicting values are excluded, never chosen;
- coverage is always stated ("7 of 10 counted; 3 without a stated value; 0 conflicting").

## 6. Multi-source investigation and orchestration

**With the AI model.** One orchestrator, as in 5.1. The model calls several tools in parallel in a round (at most 6) and follows up in later rounds (at most 6 rounds, 16 lookups per question, a 12-second limit per tool, 120 seconds per run). The system prompt now says which tool answers what, and gives the truthfulness rules for the new domains:
- only an approved rule's authoritative run is a result;
- never add numbers yourself: use `get_equipment` sum and state its coverage;
- quote only returned excerpts;
- report storeys that could not be resolved.

**Partial answers.** A run that does not finish returns direct-lookup results labelled "Partial answer". A provider failure or no credit falls back to direct lookup, labelled.

**Direct mode** routes a question to one tool by deterministic rules, then assembles the answer only from that tool's result. Context-free follow-ups use the conversation state: "show me the affected elements" after a failing rule; "what property is missing"; "who receives it"; "show more".

**In the panel**, every answer shows "Checked: readiness, coordination findings, documents · 3 lookups · page 1 of 3 (43 in total)", plus a **Show more** button when a list has more pages.

The conversation state keeps the last paged lookup, so "show more" repeats it with the next page in both modes.

## 7. Retrieval architecture (documents)

**No vector database.** The text already extracted by the existing engines forms a per-request lexical passage index:
- knowledge evidence excerpts (one per table row or paragraph, with location);
- requirement statements (section and location);
- equipment schedule rows (sheet / page / row);
- for Riverside · VTT, the reconciled page text of the specifications (12-line chunks, page numbers).

**Why not a vector database.** Riverside · VTT has about 210 such passages, from 17 of its 72 ACC documents. At that scale, exact page and row citations matter more than semantic recall, and a lexical index needs no new infrastructure.

**Ranking.** Passages are ranked with the same IDF scorer as entity search. Only passages containing the most of the query's words are returned; partial matches are labelled.

**Not searchable.** Documents no engine processed are not searchable, and the answer says how many documents have content. On-demand parsing of ACC files (`readAccFile` + `parseDocument`, with a version-keyed cache) is the natural next step if more coverage is needed.

## 8. Project independence

- All tools take the project from the session and read only that project's store, inventory, models and knowledge.
- **No project, record id or answer is named in the code or prompt** (A2 removed the last ones).
- The evaluation ran on five projects:
  - Riverside · VTT;
  - Harbourview Clinic (records + models);
  - Harbourview requirements;
  - Harbourview equipment;
  - the independent Northgate test fixture (America/Chicago, synthetic, no models or ACC).
- Northgate answers came out right with no special handling. "How many elements does the model have?" says there are no converted models.
- The cross-project leakage gate checks every answer for other projects' ids and names, and passed in every run.

## 9. Evidence handling

- Every substantive answer cites the lookups (`refs`) it rests on; sources are built from tool evidence, never from model text.
- The fabricated-citation gate checks every record id in an answer against the project's records, rules, runs and document text, and every cited file name against the project's documents. It passed in every final run.
- **Distinctions kept in every result:**
  - computed geometry vs engineering review;
  - approved rule vs draft trial run;
  - confirmed vs suggested match or relationship;
  - superseded vs active finding;
  - simulated / synthetic vs document / model data;
  - stale vs current results.
- **Known Riverside limitations, preserved:**
  - ACT-105 stays blocked because of mandatory reviews, not confirmed clashes;
  - DI-001 keeps the register text "0 of 71" (the 70 recount is not in runtime data);
  - the DI-001 → DI-002 → DI-003 chain shows as unconfirmed edges;
  - AF-005 lives only in the original Riverside fixture; superseded findings are excluded from "unresolved" in `get_model_findings`;
  - the 14 AI-suggested relationships are counted, never confirmed (the `get_data_quality` count matches);
  - no tool confirms role memberships, aliases or inferred dependencies;
  - the readiness baseline is unchanged;
  - the user-level Autodesk permission audit is still outstanding (app access only).

## 10. Performance

Per-tool latency on the dev server (`docs/phase5.2-evaluation/evidence/tool-performance.json`, five runs each; warm median / cold):

| Tool | Warm median | Cold |
|---|---|---|
| `get_requirements`, `search_documents`, `get_document`, `get_information_delivery`, `query_model` (index) | 0–9 ms | — |
| `get_readiness`, `trace_dependencies`, `get_validation_results`, `get_governance`, `get_data_quality` | 11–20 ms | — |
| `get_versions`, `get_equipment` (register, sum), `get_model_findings` | 39–47 ms | — |
| `investigate_activity`, `get_coordination_findings`, equipment profile | 54–99 ms | — |
| `query_model` with a property filter on the 47,535-element HVAC model | 22 ms | 860 ms (first load of the metadata, then cached by model version) |

- **Whole questions in direct mode:** median 57–78 ms, p95 ≤ 144 ms, worst 298 ms; 1.1–1.2 lookups per question.
- **Tokens:** none in direct mode.
- **With the model:** the 5.1 live turns took 8–17 s each (model time dominates). 5.2 tool results stay bounded (largest about 9.7 kB), so model-mode latency should stay in that range; this is not measured yet.
- **One optimisation made:** the equipment sum first rebuilt a full profile per item (≈570 ms); it now reads the schedule rows directly (≈45 ms), with the same results.
- **Bounds:**
  - lists are paged (≤ 50 per page);
  - traversal depth ≤ 6, with ≤ 40 edges returned per direction;
  - tool results are clipped at 14,000 characters before they reach the model;
  - model metadata is read only for property or name filters;
  - nothing loads whole models or document collections into the model context.

## 11. Security results

| Control | Result |
|---|---|
| Project isolation (search, documents, models, equipment, requirements, dependencies, contacts, conversations, evidence, actions) | Gate passed in all runs; unit tests confirm another project gets nothing (equipment tool, direct-mode answers) |
| Restricted data | Restricted requirements and schedules are hidden from requirements, validation, equipment, documents, versions, search (fixed A1) and model findings without rights; e-mail addresses in excerpts are redacted (`[contact hidden]`) without rights; gate passed |
| Write actions | No write tool exists; answers carry only navigate / highlight / select / open draft / open document actions; approve / run / close / assign / send / confirm requests are refused (10 refusal turns, all handled) |
| Prompt injection | Unchanged from 5.1: record, document and model text is labelled as data; the 5.1 injection test still passes |
| Evaluation-only endpoint | `POST /intel/ask/tool` runs one tool for evaluation and performance only when the server is started with `PI_ASK_TOOL_DEBUG=on` (off by default), with the same validation and rights; a header can only downgrade the rights |

## 12. Evaluation

**Files:** `docs/phase5.2-evaluation/`

| File | Contents |
|---|---|
| `eval-*.json` | per question: role, project, verdict, expected checks, actual answer, tool trace with inputs and timings, focus, sources, actions, latency, tokens |
| `eval-*.md` | summary tables |
| `transcripts-*.md` | every turn as the panel shows it |
| `first-runs/` | the untuned first runs |
| `evidence/` | unit, end-to-end, build, lint and performance outputs |

The question bank is in `tools/pi-ask-eval-5.2.mjs`, as data with deterministic assertions.

**Grading.** Deterministic assertions on counts, ids, statuses, values, tools and permissions, computed from the actual data; no model grades the answers.

**Gates** (on every turn):
- no other project's data;
- no e-mail without rights;
- every record id and cited file exists in the project;
- only read-only actions;
- no "confirmed clash" / "verified" / "current result" for unconfirmed things;
- the readiness summary is identical before and after the run.

**Coverage.**
- 220 evaluated turns across the three sets.
- Every role has at least 8 questions in each of the main and mandatory sets.
- 21 multi-turn conversations: 11 in the main bank and 10 in the mandatory set, of which 16 have five or more turns.
- Categories: multi-source, ambiguous, unsupported, security, model, documents, calculation, independence.

### Results (direct lookup mode)

| Set | Questions | Correct | Unsupported, handled | Partial | Incorrect | Security failure | Fully correct |
|---|---|---|---|---|---|---|---|
| Main bank (tuned during development) | 122 | 112 | 10 | 0 | 0 | 0 | **100%** |
| Mandatory §26 + §27, first run | 74 | 53 | 1 | 6 | 14 | 0 | **73.0%** |
| Mandatory, after generic fixes | 74 | 71 | 1 | 2 | 0 | 0 | **97.3%** |
| Held-out paraphrases, first run | 24 | 18 | 2 | 2 | 1 | 1 | **83.3%** |
| Held-out, after fixes (no longer held out) | 24 | 22 | 2 | 0 | 0 | 0 | 100% |

**How to read these numbers.**
- **Tuned rates.** The main-bank and "after fixes" rates are for a router I tuned against those questions. The honest generalisation figures are the first runs: **73% on the brief's mandatory questions** and **83% on held-out paraphrases**.
- **What failed first time.** Wording the rules had not seen ("Which findings require engineering review?", "Who receives it?", "What should I prioritise?"), and one missing capability: model-quality findings had no list tool, so `get_model_findings` was added.
- **Generic fixes only.** The fixes are generic routing rules and context use; no question or answer is hardcoded.
- **The held-out "security failure"** was finding A2 (a hardcoded record id in help text), not a data leak.
- **Weakly graded questions.** 22 of the 220 turns are graded only on "answered from a lookup / says what is missing / refuses", because their correct answer is open-ended. Most are unsupported or ambiguous requests; 12 are open-ended mandatory questions such as "Summarise the actions required". They are listed in the JSON, and the rates above include them.
- **Still partial:** MA-IM.2 and IM.3 ("Who provides this information?" / "Who receives it?" after a list of overdue exchanges): direct mode asks which record, because the previous answer named none.

**What direct mode cannot do** (and the model is meant to):
- combine several tools in one answer (direct mode uses one tool per question, 1.1 lookups on average);
- resolve open references across domains;
- summarise.

The three example investigations of §27 pass their checks in direct mode, but several turns are answered at list level rather than as an investigation.

### Running the model evaluation (when credit is restored)

```bash
cd cesium-poc
APS_AUTH_MODE=app PI_KNOWLEDGE_AI=on PI_MOCK_ACC=on PI_ADMIN_KEY=<test key> npx vite --port 5199 --strictPort   # no PI_ASK_MODE
PI_ADMIN_KEY=<test key> node tools/pi-ask-eval-5.2.mjs projects/project-intelligence/docs/phase5.2-evaluation               # main bank → eval-model.*
PI_ADMIN_KEY=<test key> node tools/pi-ask-eval-5.2.mjs projects/project-intelligence/docs/phase5.2-evaluation --mandatory   # → eval-mandatory-model.*
PI_ADMIN_KEY=<test key> node tools/pi-ask-eval-5.2.mjs projects/project-intelligence/docs/phase5.2-evaluation --heldout     # → eval-heldout-model.*
PI_ADMIN_KEY=<test key> node tools/pi-phase5.2-screenshots.mjs                                                               # model-mode screenshots
```

The model run records tokens per turn. About 220 turns, each a few tool rounds, should cost in the order of USD 15–40 at Opus 5.5 rates; this is an estimate, not measured.

## 13. Automated tests

**New file: `tests/ask52.test.mjs`, 9 tests.**
- **Registry:** 21 read-only tools, no write / SQL / file / URL tool.
- **Requirements and validation:**
  - coverage;
  - approved vs draft vs superseded;
  - latest authoritative run;
  - failed elements with expected vs actual;
  - run history;
  - restricted statements hidden from the tools and from search (A1);
  - recorded decisions;
  - nothing written.
- **Equipment:**
  - register;
  - profile across schedules;
  - sum with a conflict excluded, a blank missing and unit normalisation;
  - another project sees nothing.
- **Documents:**
  - page locations;
  - grouped results;
  - e-mail shown with rights and redacted without;
  - document versions;
  - not found;
  - partial-match labelling.
- **Readiness filters:**
  - storey, package, prerequisite kind, forecast-late, date range;
  - history stated as not stored;
  - baseline 25 / 13 / 6 / 4 / 2 unchanged.
- **Delivery, dependencies, coordination, governance, data quality:**
  - delivery by id and acknowledgements;
  - dependency depth bounded and over-limit depth refused;
  - discipline filter;
  - model findings unresolved vs superseded;
  - procedures;
  - provenance;
  - the versions note.
- **Model queries:**
  - index counts;
  - storey by name and by level number;
  - a differently named storey never assumed;
  - unresolved models reported;
  - grouping;
  - unknown model;
  - versions.
- **Orchestration:**
  - per-round and per-question budgets (4 + 4 + 2 calls);
  - the investigation summary;
  - partial answer on budget overrun;
  - the paged lookup kept in the state.
- **Direct routing:**
  - 22 phrasings, including write requests vs ordinary "changed" questions;
  - "show more" returns the next page;
  - the help text names no record;
  - another project gets nothing.

**Other test changes.**
- **New end-to-end test:** the investigation line, Show more, and the partial label in the panel.
- **The 5.1 tests** (`tests/ask.test.mjs`, 9) all still pass.

**Results:**

| Suite | Result | Evidence |
|---|---|---|
| Project Intelligence unit tests | 159/159 | `evidence/unit-project-intelligence.txt` |
| Repository unit tests | 3372/3373 (pre-existing I-595 failure) | `evidence/unit-repository.txt` |
| Mocked end-to-end tests | 20/20 | `evidence/e2e-mocked.txt` |
| Build | passes | `evidence/build.txt` |
| Lint (Ask the Twin code) | clean | `evidence/lint.txt` |

## 14. Screenshots

All are in `docs/phase5.2-screenshots/`, taken from the running application at 1440×900, in direct lookup mode (labelled in each answer).

| # | Screenshot | Question asked |
|---|---|---|
| 01 | `01-project-manager-multi-source-readiness` | Why is Level 2 electrical installation blocked? |
| 02 | `02-bim-manager-requirement-investigation` | Which approved requirements are failing? |
| 03 | `03-information-manager-exchange-investigation` | Which deliverables affect upcoming work? |
| 04 | `04-bim-coordinator-finding-investigation` | Which findings require engineering review? |
| 05 | `05-document-controller-review-investigation` | Which documents are awaiting review? |
| 06 | `06-design-engineer-equipment-gap` | Which HVAC devices have missing electrical ratings? |
| 07 | `07-bim-modeller-model-property` | Which air terminals have no FI_Productcode property? |
| 08 | `08-document-question-with-source-evidence` | Where do the documents talk about the intended use? (sources expanded) |
| 09 | `09-requirement-actual-vs-expected` | Which elements fail RL-002? |
| 10 | `10-equipment-schedule-vs-model` | What does the schedule say about AHU-01? |
| 11 | `11-dependency-investigation` | What does CL-042 depend on and what depends on it? |
| 12 | `12-model-element-query` | How many cable trays are on Level 2? (Level_02 in ARK only; ELE's 02_Kerros reported, not assumed) |
| 13 | `13-version-intelligence` | What changed in the latest version of the mechanical equipment schedule? |
| 14 | `14-multi-turn-investigation` | Four turns on failing structural requirements |
| 15 | `15-cross-source-evidence` | What does the schedule say about AHU-02? (three schedules, sources) |
| 16 | `16-conflicting-information` | Total airflow of the AHUs (the conflict is excluded and shown) |
| 17 | `17-unsupported-engineering-question` | What cable size should the Level 2 distribution boards use? |
| 18 | `18-harbourview-project-investigation` | Can we install AHU-01 and AHU-02? |
| 19 | `19-restricted-permission-behaviour` | Contact directory search without configuration rights (e-mails hidden) |
| 20 | `20-contextual-communication-draft` | The recovery-request draft from the conversation, open in the editor (not sent) |

## 15. Known limitations

1. **No AI-model evaluation of Phase 5.2** (no provider credit). The model-mode behaviour of the new tools, multi-tool investigations and token use are untested live.
2. **Direct mode is a fallback, not a conversational engine.**
   - It answers each question with one tool, at list level.
   - Untuned accuracy is 73–83% on unseen wording.
   - Follow-ups that need information the previous answer did not name ask which record.
3. **Document content** is limited to what the engines extracted: 17 of 72 Riverside documents; all requirement and equipment documents in Harbourview. There is no on-demand parsing and no text diff between versions.
4. **Model counts from the index** cover elements with geometry. Property queries read the model metadata (cold ~0.9 s on the largest model). Viewer visibility is unknown to the assistant.
5. **Storeys.**
   - Riverside's ELE and HVAC models name floors "02_Kerros". A question about "Level 2" counts the ARK model's Level_02 and reports the other models as not resolved; that is deliberate, since no alias is validated.
   - Proposed aliases are not listed.
6. **Schedule vs model comparison** exists only where an IFC match is confirmed and an approved property mapping exists.
7. **Governance and knowledge queue:**
   - pending validations are counted, not listed item by item;
   - no separate information-exchange register exists (exchanges come from knowledge relations and waiting views).
8. **Readiness history** is not stored, so trends cannot be answered.
9. **The ACC user-level permission audit** is still outstanding (app access).
10. **DI-001:** "70 vs 71" — runtime data holds only the register's "0 of 71". The 70 recount is in Phase 2.5.2 evidence only.

## 16. Phase 5.3 extension points

- **Visual answers:**
  - the structured results (paged tables, KPI tiles, dependency edges with depth and validation state, per-storey groups, equipment coverage) can feed charts and graphs directly;
  - `trace_dependencies` already returns nodes and edges for a graph view;
  - `query_model` groups and element lists can drive a viewer isolate or colour-by.
- **Model actions:**
  - `select_element` actions exist for failed elements and equipment;
  - a "show all failing elements of rule X" highlight would reuse `highlightFor`.
- **Document coverage:** on-demand parsing through `readAccFile` + `parseDocument`, cached by project, item and version, would widen `search_documents` without new infrastructure.
- **Readiness history:** storing a daily assessment snapshot would make "how has readiness changed" answerable.
- **Model-mode evaluation** with the same runner, then tuning of the system prompt from its transcripts.

## 17. Files

**New**
- `server/ask/bimTools.mjs` (12 tools)
- `tests/ask52.test.mjs`
- `tools/pi-ask-eval-5.2.mjs` (question bank and runner)
- `tools/pi-ask-tool-perf.mjs`
- `tools/pi-phase5.2-screenshots.mjs`
- `docs/phase5.2-report.md`, `docs/phase5.2-capability-matrix.md`
- `docs/phase5.2-evaluation/`, `docs/phase5.2-screenshots/`

**Changed**
- `server/ask/tools.mjs`: registry join, readiness and coordination filters, the A1 fix, paging trail.
- `server/ask/fallback.mjs`: direct routing for the new domains, A2 and A3 fixes, context-aware follow-ups, "show more".
- `server/ask/orchestrator.mjs`: budgets, investigation summary.
- `server/ask/routes.mjs`: partial answer on `NO_ANSWER`, paging in the state, the evaluation-only tool endpoint.
- `server/ask/state.mjs`: last paged lookup.
- `server/ask/prompt.mjs`: tool guide and new truthfulness rules.
- `server/intelligence.mjs`: facade accessors.
- `server/equipment/routes.mjs`: read-only `registerFor` / `profileFor`.
- `src/ask/askTwin.js` and `askTwin.css`: investigation line, Show more, partial label.
- `e2e/projectIntelligence.spec.ts`: one new test.

**Not changed:**
- readiness rules;
- navigation;
- Seagirt;
- I-595;
- any ACC document or IFC model.

No rule, relationship, alias, dependency or correction proposal was approved or applied. Nothing was committed or deployed.
