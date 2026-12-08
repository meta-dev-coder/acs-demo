# Phase 2.5.2: Generic Equipment Schedule Intelligence

**Status:** implemented and tested. Not committed; awaiting review.
**Date:** 8 December 2026.
**Test data:** the fictional *Harbourview Clinic · equipment* and *Harbourview Clinic · schedules only* projects, served by the MOCK ACC test integration.

**Acceptance criterion:** an unrelated project's equipment schedules can be extracted, mapped, validated and compared with IFC models through configuration and authorised review, with no new project-specific parsing function. This is met:
- All ten acceptance scenarios (A–J) run through one generic pipeline.
- Three new schedule layouts (Excel, PDF, CSV) needed no code: only column mappings approved by the test reviewer.
- The VTT Granlund schedule, a record-oriented PDF, reads through the same pipeline with a declarative layout profile. That profile is configuration, not a parser.
- The Granlund adapter is unchanged and still in place.

**Not done in this phase:** engineering calculations, an AI-drafted equipment *rule*, OCR, and splitting combined cells (§17).

---

## 1. What was built

| # | Deliverable | Where |
|---|---|---|
| 1 | Generic extraction framework | `server/equipment/extract.mjs` |
| 2 | Extensible property catalogue (30 properties, 14 categories, custom project properties) | `server/equipment/catalogue.mjs` |
| 3 | Semantic column mapping: deterministic proposals, optional AI proposals, authorised approval, templates | `server/equipment/mapping.mjs`, `server/equipment/ai.mjs` |
| 4 | Deterministic unit and value normalisation | `server/equipment/units.mjs`, the shared `UNITS` table in `requirements/rules.mjs` |
| 5 | Requirement-driven validation: an `equipment` target in the rule schema, using the same engine | `requirements/rules.mjs`, `equipment/records.mjs` (entities) |
| 6 | Schedule ↔ IFC matching | `server/equipment/match.mjs` |
| 7 | Schedule ↔ model property comparison | `match.mjs › compareValue` |
| 8 | Cross-document comparison | `match.mjs › crossDocument` |
| 9 | Equipment Intelligence workspace: a tab in Models & Documents (no new navigation section) | `src/views/equipment.js` |
| — | Routes, storage, wiring | `server/equipment/routes.mjs`; `eq_documents`, `eq_items`, `eq_audit` in `server/store.mjs`; `server/intelligence.mjs`, `server/api.mjs` |

**Reused existing components:**
- Document parsing (DOCX tables) and CSV parsing from the registers module.
- PDF text (with a new positional reader, `pdfPageItems`).
- The rule engine, safe patterns and units.
- Requirement extraction and the rule lifecycle; equipment rules are approved like any other.
- Knowledge-graph responsibility resolution (`resolveRecord`) and the readiness engine (`assessReadiness`).
- The information-request draft editor (`openDraftEditor`).
- The federated viewer.
- MOCK ACC versions.
- The audit-trail pattern.

**Unchanged:** the Granlund parser (`server/vtt/documents.mjs`).

---

## 2. Extraction

| Source | Handled |
|---|---|
| Excel | Every worksheet; several tables per sheet (blank rows, title rows); merged cells and two-row group headers ("Supply Air › Airflow"); unit rows under the header; units in headers ("Flow Rate (l/min)", "[m³/h]", ", kW"); notes and blank rows kept apart; numbers stay numbers |
| CSV | The same header and unit logic |
| DOCX | The tables the shared parser reads |
| Text PDF | Text items with positions; columns from the header; several tables; a table continuing on the next page under a **repeated header** (skipped and counted); page footers kept as notes; missing cells left empty |
| Record-oriented documents | A declarative layout profile (configuration). `records` means an identifier line followed by "label unit value" lines (the Granlund style). `lines` means one record per line, with capture groups as fields. Patterns pass the rule engine's safe-pattern check. An AI layout proposal (`POST /profiles/:doc/ai`) is validated the same way and needs approval. |
| Scanned PDF | Reported: "no text layer … not supported". Nothing is guessed. |

**Quality guard:** text that looks like a table but doesn't hold together as rows and columns is rejected, and a limitation is recorded. On the Granlund document this turned 9 false "tables" into an honest "no table recognised" (§12).

**Preservation:** every value keeps its original text and unit, and its source (document, version, sheet or page, row or line). Values are never invented.

---

## 3. Data model

An equipment record (`records.mjs`) holds:
- **Identity:** a stable id (`EQ-` plus a hash of the document lineage, table structure, identifier and occurrence) and the project.
- **Source:** the document, version and number, table, sheet, page, row or line.
- **The equipment:** original identifier and its normalised key, category (with where it came from), description, system, location.
- **Original cells:** every column, mapped or not.
- **Normalised properties:** value and canonical unit, the original value and unit, and a state.
- **Status:** extraction method and mapping status.

Linked IFC elements and validation results are joined by key, not copied.

**Value states:**
- `value` (with a qualifier, e.g. "(preliminary) 0,9");
- `empty` (blank, "-", "TBC", "N/A", kept as written);
- `invalid` (not a number, a range, an ambiguous separator);
- `unit_missing`, `ambiguous_unit`, `incompatible_unit`;
- `unconfirmed` (the mapping isn't approved).

Records don't need every field, and custom project properties are supported.

---

## 4. Semantic mapping

**Deterministic proposals.** Each column is scored against each catalogue property on:
- header terms (candidates, never equivalences);
- unit dimension (a wrong dimension rules a property out);
- sample values (a physical quantity needs numbers; a column with a unit isn't free text);
- table category.

Close candidates make the column **ambiguous**. A bare "Power (kW)" is always ambiguous: input, motor output or capacity. Supplier is never mapped as manufacturer.

**AI proposals.** `claude-opus-5-5` receives headers, units and up to 5 sample values per column. It never sees IFC data or full rows. Output is a structured schema, validated on the server. Unknown properties and wrong dimensions are dropped with the reason, and injected instructions are rejected. The AI never approves a mapping.

**Approval.**
- Done by an authorised user per table, optionally saved as a template.
- A template is applied only to an identical table structure.
- Unmapped columns are kept on every record.

**Live evaluation** (7 tables, 44 columns; `phase2.5.2-evidence/ai-mapping-evaluation.json`):
- The AI and the deterministic proposals agreed on **43 of 44 columns**.
- **The one difference** was pump "Duty" ("LTHW primary"): the AI proposed system, deterministic proposed description. Both are defensible; the reviewer chose system.
- **"Power (kW)":** the AI left it null with alternatives `motor_output_power / electrical_input_power`, and noted that "0.55 kW is a typical motor rating … the engineer should confirm".
- **Requests:** 7 (4.0–8.2 s each, 38.7 s in total), cached by request. A repeat request was served from the cache without calling the model.

---

## 5. Units

All conversions are deterministic, using the shared table extended with dm³/s, l/min, m³/min, MPa, bar, mbar, VA, kVA, %, lm, K and rpm.

**Supported examples:** W↔kW, Pa↔kPa↔bar, l/s↔m³/h, l/min↔m³/h, mm↔m, kg↔t, V↔kV, A↔mA.

**Refused:**
- kW ↔ kVA (apparent power is its own dimension; "needs a power factor");
- motor output ↔ electrical input (different properties);
- thermal ↔ electrical (different properties);
- pump head in m ↔ kPa (needs a density).

**Flagged for clarification, never converted:**
- **Ambiguous units:** hp, gpm, ton, mWC.
- **Unknown units:** "dB(A)", "kW/m³/s".
- **Ambiguous numbers:** "2,500" is ambiguous unless the table's number format is established, either point or comma (Finnish "0,9").

---

## 6. Requirement-driven validation

**Rule schema.** `select.target: "equipment"`, `select.entities` lists equipment categories, and checks target `{kind: "equipment", property}`. All existing operators, units, conditions and the review lifecycle apply. An IFC rule cannot check equipment properties, and vice versa. The Rule Library's visual editor has a **Validation target** choice (screenshot 21).

**Validation runs on equipment, not on files.**
- Records with the same identifier in different schedules are validated **together only after a person confirms they are the same equipment**.
- Until then, and for a tag repeated within one schedule, each record is validated on its own.
- A property stated with different values is **conflicting**, which gives insufficient evidence. Neither value is chosen.

**Mandatory comes only from approved requirements.**
- Without an approved rule, a missing value is an *observation*.
- A required property that is missing is a **confirmed gap**, naming exactly which property and what each schedule wrote.
- Unconfirmed requirements are listed separately.

**What the results distinguish:**
- required property missing;
- optional property missing (observation);
- applicability unknown (no category);
- invalid value;
- ambiguous or unconfirmed mapping;
- conflicting values;
- unsupported engineering check (requirement capability, as in 2.5.1);
- insufficient source evidence.

No engineering threshold was introduced.

---

## 7. Matching and comparison

**Matching.**
- **Evidence:** IFC Tag, IFC Name, or configured identifier properties, compared exactly and then on a normalised key ("AHU-01" = "ahu 1"), with an IFC class check against the category.
- **Statuses:** proposed (high or medium), ambiguous (several elements, or a tag repeated in a schedule), unmatched.
- **Never used:** fuzzy similarity, or a GlobalId as an identifier.
- **Confirmation:**
  - A person confirms each match, and one-to-many is allowed.
  - An ambiguous match cannot be confirmed without an explicit choice (409).
  - An element that isn't a candidate is refused (400).
- **Model versions:** on a new model version, a confirmed match is re-checked: still valid, or requires revalidation.

**Comparison.** Only on confirmed matches and **approved** property comparisons (schedule property ↔ IFC property, with an optional approved tolerance; none was set, since none is documented).
- **Statuses:** match, equivalent after conversion, conflict, missing in schedule, missing in model, incompatible units, mapping unconfirmed, insufficient.
- **Precedence:** not established unless an authorised decision with a basis sets it, so a disagreement is a **discrepancy**. Models are never changed.

**Cross-document.** The same property is compared across schedules. Different quantities that share a unit are shown side by side, "never compared or substituted". Differently worded descriptions are not reported as conflicts.

---

## 8. Knowledge, responsibility and readiness

**Equipment profile relationships:**
- belongs to system;
- represented by an IFC element (confirmed match);
- described by a document (with location);
- requires a property (approved rules);
- information provided by the responsible role;
- required by deliverable;
- required by activity.

**Responsibility** is resolved through the existing `resolveRecord`, using the schedule's **document number**: HC-MEP-SCH-0001 → *Building services engineer*, documented in `HC-Equipment-Responsibility.csv`. It is never inferred from the discipline. A schedule without a document number shows "Contact not established".

**Readiness.**
- Activity links come from the **validated prerequisite register** (HC-1010 needs HC-MEP-SCH-0001, Mandatory).
- A gap is shown as **potential downstream exposure**. The activity's state is the readiness engine's finding about the *deliverable* ("HC-1010 is blocked by HC-MEP-SCH-0001 (deliverable Submitted), not by this gap alone").
- Equipment gaps never become blockers by themselves.
- Approved-rule findings join as computed Model Audit records (`VF-<rule>-Equipment schedules`). They affect readiness only through a prerequisite link.
- The DI-001 → DI-002 → DI-003 dependency was not touched.
- Riverside readiness is unchanged (live test: 25 activities, look-ahead 24/16/5/3).

---

## 9. Workspace (screenshots in `phase2.5.2-screenshots/`)

| Tab | Content |
|---|---|
| **Equipment Register** (01) | Identifier (the spelling most schedules use, others listed), type, system and location, sources, IFC match, completeness of mapped fields, gaps and observations; search and filters. A click opens the **profile** (02–05): next action, key properties per source (original values), conflicting values, gaps, observations, IFC link, responsibility and delivery, knowledge relationships, expandable source evidence, and *Draft information request* (the existing editor; nothing is sent). |
| **Information Gaps** (06–07, 18) | Confirmed gaps (approved requirements) with requirement text and source, schedules, responsible role, approved rule, downstream exposure and action. Insufficient evidence (e.g. conflicting values), requirements awaiting a rule, and observations are kept separate. |
| **Schedule vs Model** (08–10) | Confirmed matches only: original and normalised values side by side, status, tolerance, evidence, model version. Highlight / Isolate / Fly to. Switching equipment resets the view, and elements without geometry are named, not highlighted. |
| **Mapping & Sources** (11–17) | Administration: schedules, versions, extraction time, limitations, changes; the column mapping editor (proposal, AI proposal, decision, equipment type, template); matching proposals with candidates and evidence; cross-document links; schedule ↔ model comparisons; templates and layout profiles. |

The equipment project was already on mechanical schedule **V2 (RevB)** when screenshots 01–16 were taken; screenshot 17 shows the V1 → V2 change set. The V1 results are in `phase2.5.2-evidence/` and are covered by the tests. Screenshots 19–20 show the schedules-only project, and 21 the equipment rule in the Rule Library.

---

## 10. Acceptance scenarios (non-VTT, generic processing only)

| | Scenario | Result |
|---|---|---|
| A | Excel: 3 sheets, 4 tables, alternative names and units | AHUs (merged two-row header + units row: "Supply Air – Airflow [l/s]", "Fan Motor – Motor Output [kW]"), Pumps (units in headers), Extract fans and Fan coil units on one sheet; notes, TBC and a legitimate 0 Pa kept. Supplier ≠ manufacturer; Motor Rating → motor output. ✓ |
| B | PDF: repeated headers, two tables, missing values | AHU table on page 1; the pump table continues on page 2 (1 repeated header skipped, 2 footers kept as notes); AHU-03's empty electrical input stays empty; evidence "page 1, line 5". ✓ |
| C | CSV electrical schedule | Tags "AHU 01" / "P 02"; voltage (V), phase, FLC (A), input power (kW); "abc" FLC reported as invalid. Linked to the mechanical records by normalised identifier (after confirmation) and to IFC (AHU 03 exact). ✓ |
| D | 2,500 l/s vs 9,000 m³/h | **Equivalent** (Excel vs PDF), and both equivalent to IFC 2.5 m³/s. ✓ |
| E | Motor output vs electrical input | AHU-01 5.5 kW motor output and 6.4 kW electrical input are shown separately, never compared. The bare "Power (kW)" is ambiguous until a reviewer decides. ✓ |
| F | Required vs optional | With no approved rule: 0 confirmed gaps, observations only. With the two approved rules (from the specification): RevA gaps are **AHU-03** (electrical input power blank in every linked schedule) and **P-02** (pump head). The weight recommendation stays an observation. ✓ |
| G | Schedule ↔ IFC discrepancy | 7 confirmed matches. AHU-02 airflow **conflict** (2.0 vs 1.6 m³/s); AHU-03 airflow **missing in model**; manufacturer Northwind Air vs Coolbreeze **conflict**; P-01 252 l/min = 4.2 l/s = 0.0042 m³/s **equivalent**. The highlight lights exactly the confirmed element (browser test). ✓ |
| H | Ambiguous match | FCU-01 on two rows and on two IFC elements gives **Needs a choice**; confirming without a choice is refused (409); a non-candidate element is refused (400). ✓ |
| I | Version change (RevB) | Stale as soon as ACC lists V2 ("a newer schedule version is in ACC, not read yet"). Changes: +EF-02, +FCU-03; −FCU-01 (row 2), −FCU-02; AHU-02 airflow 2000 → 1600 l/s; newly stated AHU-03 weight and P-02 head. Only the renamed "Extract fans" table needed re-approval (its rows "awaiting mapping", not "emptied"). Re-run: P-02's gap closed; AHU-02 airflow now **conflicts between schedules** (1600 l/s vs 7200 m³/h), which is insufficient evidence, not a pass. V1 is kept. ✓ |
| J | Schedules without IFC | Register of 8 equipment, validation works, "Schedule vs model is unavailable" (screenshots 19–20). ✓ |

---

## 11. Test approvals (fictional fixtures only)

Every approval used the existing workflow and carries the note: *"TEST APPROVAL by the authorised test operator for the fictional Harbourview Clinic Phase 2.5.2 acceptance test: demonstration and software validation only, not professional engineering approval."* Details are in `phase2.5.2-evidence/test-review-log.json`, `equipment-audit.json` and `requirements-rules-audit.json`.

| Item | Approved | Evidence |
|---|---|---|
| Column mappings | 7 tables (+1 re-approval after RevB) | Proposals as made, except two decisions. **Extract fans "Power (kW)" → electrical input**: the load schedule states EF-01 Input Power 0.55 kW. **Pumps "Duty" → system**: "LTHW primary/secondary" names the circuit, as the AI proposed. |
| Cross-document links | 7 | Same identifier or normalised identifier; descriptions agree |
| Equipment rules | RL-001, RL-002 | Properties and categories taken from the requirement text; presence checks only |
| Matches | 7 | Exact identifier on the element. FCU-01 is left for a choice. |
| Comparisons | 8 | One IFC property name per catalogue property; no tolerance (none documented) |

---

## 12. VTT comparison (Granlund HVAC device schedule, 76 pages; read-only)

`tools/pi-vtt-equipment-comparison.mjs` → `phase2.5.2-evidence/vtt-equipment-comparison.json`.

| | Granlund parser (adapter) | Generic, no configuration | Generic + layout profile + Finnish field mapping (configuration) |
|---|---|---|---|
| Devices / records | 207 | 0. "No table … a record-layout profile can describe it" (9 false tables rejected) | **207, same identifier set** (no identifier only in one) |
| Electrical input power stated | 0 of **70** | — | 0 of **70** |
| Voltage stated | 0 of 56 | — | 0 of 56 |
| Airflow | 80 of 82 (any label containing "ilmavirta") | — | Kept apart: supply airflow 52 of 64, extract airflow 36 of 48 (custom properties), design "Ilmavirta" 0 of 4 |
| Water flow | 85 of 93 | — | 33 of 73 stated, 7 "(alustava)" with no number (needs clarification) |
| Time / memory | — | 0.31–0.61 s | 0.14–0.18 s, 174–178 MB RSS |

**Explanation of the differences:**
- **Baseline.** The previously reported "0 of 71" can't be reproduced. The current adapter, on the same file, gives 70 relevant devices (and voltage 0 of 56, as reported). The earlier thermal "33 of 36" is now 32 of 32. The counts depend on the adapter's label patterns at the time.
- **Extraction.** The document is record-oriented, not tabular. Generic table extraction correctly refuses it. The profile (one pattern for identifier lines, one for system headings, page-header patterns, field labels and units) reads it fully.
- **Identification.** Identical: "G1 101 LS 01" style identifiers from the same parts.
- **Mapping and applicability.**
  - The adapter's "air_flow" counts supply, extract and design airflow together.
  - The generic mapping keeps different quantities apart.
  - For water flow the adapter also counts primary- and secondary-circuit flows ("Ensiöpiiri/Toisiopiiri, nestevirta"), which are separate quantities. The generic mapping used the plain "Nestevirta" field only.
- **Missing values.** The adapter counts any text as stated, including "(alustava)" without a number. The generic reader takes "(alustava) 0,9" as 0.9 with a *preliminary* qualifier, and a qualifier alone as not stated.
- **Matching.** Against the 68,423-element Riverside models, all 207 records are **unmatched**: the VTT IFC carries only generic device codes ("P"), so no element holds the identifier. The adapter listed same-class elements as "requires confirmation"; the generic engine does not use class + code similarity.
- **Unsupported structures.** Units "dB(A)", "dB", "m/s" and "kW/m³/s" are reported as unknown (not converted). Combined "heating/cooling capacity" stays unmapped.

The Granlund adapter is kept, and no Riverside document, finding or readiness was changed. The profile and the Finnish mapping exist only in the comparison tool; they were not saved to the Riverside project.

---

## 13. Phase 2.5.1 carry-over

- **Model Audit Register:** shows "N from approved rules" (status `computed`) instead of "Not imported". Tested.
- **MOCK ACC version endpoint:** returns 404 unless the mock test integration is on (tested with `mockAcc: null`), and needs administrator rights plus the allow-list.
- **IfcSpace geometry:** kept in the converter backlog. The converter is shared with Seagirt, so the change is not small and isolated.
- **Also fixed:**
  - Metadata now reads IFC derived units (e.g. m³/s); `METADATA_VERSION` 2 marks older metadata outdated.
  - The new-project name check returns 400, not 500.
  - "Responsibility…" file names are classified as governance.
  - "Load schedule" files are classified as equipment schedules.
  - The Models & Documents header no longer repeats "(MOCK ACC)".

---

## 14. AI reliability and performance

**AI use and safety:**
- AI is used only for semantic mapping and record-layout proposals.
- Row extraction, value parsing, units, validation, matching, comparison and version comparison are deterministic.
- Document text is data, structured output is validated, and the AI cannot approve anything.
- **Without AI:** previous mappings stay, manual mapping works, validation continues, and the AI buttons say why they're unavailable (503).

| Measurement | Result |
|---|---|
| Processing a schedule | CSV 7 rows 1 ms · Excel 4 tables 27 ms · PDF 2 tables 240 ms (+38 MB RSS) · Granlund 76-page PDF with profile 141 ms |
| AI mapping | 7 requests for 7 tables, 4.0–8.2 s each; cached (a repeat costs no request); samples only |
| Equipment rule run | ≤1 ms (Harbourview) |
| API (Harbourview) | register 51 ms · gaps 44 ms · matches 5 ms · comparison 15 ms · profile 56 ms |
| Matching on 68,423 IFC elements (207 records) | 168 ms after a 1.0 s model load; 625 MB RSS for the whole tool process |

---

## 15. Permissions and isolation

All equipment data is project-scoped. Every change needs configuration rights on the server: process, upload, mappings, AI proposals, profiles, matches, links, comparisons, settings, restriction. Tests cover:
- **Cross-project access:** register empty, document 404.
- **Restricted schedules:** hidden from users without rights, *including derived values* (the AHU-01 profile shows neither the PDF nor its 9,000 m³/h).
- **Approvals:** mapping, match and rule approvals need rights.
- **Role switching:** a role header grants nothing (403).
- **AI failure:** 502, map by hand; AI off: 503.
- **Prompt injection:** an injected AI answer is dropped.
- **Values:** invalid numbers are reported; a legitimate zero is kept.

The signed-in Autodesk user audit is still outstanding: approvals are attributed to the local administrator session. Demonstration use only.

---

## 16. Agnosticism audit: the same 42 checks, four columns

The criteria are unchanged. The three equipment-schedule checks now use the Equipment Intelligence product path. A schedule that needs a hand-written layout profile counts as **partial**.

| | Working | Partial | Failed | Not supported | Crashed |
|---|---|---|---|---|---|
| Original | 19 | 5 | 14 | 2 | 2 |
| Phase 2.4 | 24 | 5 | 7 | 6 | 0 |
| Phase 2.5.1 | 28 | 4 | 5 | 5 | 0 |
| **Phase 2.5.2** | **30** | **4** | **3** | **5** | **0** |

**Changed in 2.5.2** (all other 39 checks unchanged):

| Check | 2.5.1 | 2.5.2 | Why |
|---|---|---|---|
| Non-Granlund PDF schedule (HC-AHU-Schedule.pdf) | Failed | **Partial** | No table without configuration. A one-line layout profile reads AHU-01 and AHU-02; AHU-02's missing manufacturer and motor value stay empty. |
| Excel schedule, title rows, three layouts (RevC) | Partial | **Working** | 3 tables with identifiers and unit-bearing properties; combined cells ("230/1/50", "1.1 kW") kept as original values. |
| Electrical panel schedule CSV | Failed | **Working** | 3 panels; "Asset Tag" flagged as a second identifier candidate; DB-G1, DB-G2 and DB-F1 proposed against IfcElectricDistributionBoard by IFC Name. |

**Still failing or not supported:**
- default clash rules (model codes);
- the RASCI and information-exchange tables;
- 4-segment document numbers and the exchange dependency in Project Knowledge;
- floor-name aliases;
- the VTT-only observations and storey correspondence.

Full rows: `agnosticism-audit-comparison-2.5.2.json`.

---

## 17. Tests and build

| Suite | Result |
|---|---|
| Project Intelligence unit tests | **112 / 112**, including 4 new equipment tests: units, numbers and identifiers; scenarios A–I end to end; J; and negative cases (AI failure, prompt injection, invalid and zero values, mock endpoint outside mock environments) |
| Repository unit suite | **3325 / 3326**. The one failure is the existing I-595 road-structure test (expects 23, finds 22), reported since Phase 2.4; I-595 was not changed |
| Mocked browser tests | **16 / 16** |
| Live browser tests | **13 / 13**: the 12 existing tests plus a **Phase 2.5.2 test** (gaps, separated meanings, responsibility, highlight = confirmed element, ambiguous match, Riverside unchanged) |
| Lint | Clean for all JavaScript; the two existing `tsconfig` parse errors on the `.ts` specs remain |
| Production build | 32 s (built into a scratch folder; `dist/` untouched) |

---

## 18. Architecture

```
ACC (equipment_schedule files) / upload
  │ extract.mjs: Excel grid · CSV · DOCX tables · PDF positional tables · record/line layout PROFILE (config, safe patterns)
  ▼
tables (original cells + sources, units, number format, notes, limitations)
  │ mapping.mjs proposals ── ai.mjs proposals (headers + samples only) ── authorised approval ── templates
  ▼
records.mjs: equipment records (original + normalised values, states)      units.mjs (deterministic, shared UNITS)
  │                         │                                   │
  │ entities (linked docs)  │ match.mjs ↔ IFC (Tag/Name/props)  │ crossDocument (same property only)
  ▼                         ▼                                   ▼
rules.mjs engine (target "equipment")   confirmed matches → compareValue (approved comparisons, tolerance, precedence)
  │ approved rules → gaps / observations; VF findings → Project Intelligence (readiness only via prerequisite links)
  ▼
equipment/routes.mjs  ─ knowledge resolveRecord (doc number) ─ assessReadiness (activity links) ─ store eq_* (project-scoped)
  ▼
Models & Documents › Equipment (register · gaps · schedule vs model · mapping & sources) + federated viewer
```

---

## 19. Remaining limitations

- **Scanned PDFs:** not read (no OCR). **PDF tables:** need a text layer and a header row; wrapped multi-line cells are not joined.
- **Irregular layouts:** need a layout profile. Its patterns are written by a person or proposed by AI and approved. The AI profile proposal is implemented and tested with stand-in answers; it was not run live in this phase.
- **Word tables:** merged cells and multi-row headers are not supported.
- **Combined cells** ("400V/3ph/50Hz", "1.1 kW" in a text column) are kept, not split. Combined quantities ("heating/cooling capacity") stay unmapped.
- **AI drafting of equipment rules** is not extended: equipment rules are created in the visual editor from the requirement.
- **Cross-document identity and matches** need confirmation. There is no fuzzy matching, so a different naming scheme needs an identifier property mapping or manual choice. VTT's generic IFC device codes give no matches.
- **Tolerances and precedence** are configurable but none is set (none documented).
- **No engineering calculations** (load summation, kW ↔ kVA, motor ↔ input).
- **IfcSpace geometry** is in the converter backlog. **Named approvals** wait for the signed-in Autodesk audit.
- **VTT configuration** (profile, Finnish mapping, custom airflow properties) lives in the comparison tool and is not saved to Riverside. The Granlund adapter remains.
- **Screenshot state:** screenshots 01–16 show mechanical schedule V2 (§9).

---

## 20. Deliverables

**Code:**
- `server/equipment/*`
- `src/views/equipment.js`
- changes in `requirements/rules.mjs`, `requirements/routes.mjs`, `requirements/metadata.mjs`, `store.mjs`, `intelligence.mjs`, `api.mjs`, `mockAcc.mjs`, `onboarding.mjs`, `pdfText.mjs`, `views/models.js`, `views/requirements.js`, `views/admin.js`, `views/views.css`

**Tools:**
- `tools/pi-equipment-fixture.mjs`
- `tools/pi-vtt-equipment-comparison.mjs`
- `tools/pi-agnosticism-audit.mjs` (2.5.2 path)

**Fixtures:** `scenario/agnostic-harbourview/equipment/`

**Tests:**
- `tests/equipment.test.mjs`
- additions in `tests/requirements.test.mjs`, `tests/onboarding.test.mjs` and `e2e/workspace.live.spec.ts`

**Documents:**
- this report
- `README.md`
- `agnosticism-audit-results-2.5.2.json`
- `agnosticism-audit-comparison-2.5.2.json`
- `phase2.5.2-evidence/` (15 files)
- `phase2.5.2-screenshots/` (21)

**Restrictions observed:**
- no Phase 2.5.3 or Phase 3 work;
- no engineering calculations;
- no ACC document or VTT model modified;
- AI mappings never auto-approved;
- no engineering dependency confirmed;
- no equipment information invented;
- no emails;
- no project-specific parser in shared code;
- Seagirt and I-595 not changed;
- nothing committed.
