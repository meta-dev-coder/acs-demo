# Phase 5.4: Ask the Twin, Reports and Communication

**Status:** implemented and tested locally. Not committed, not deployed.

**Evaluation:** 132/132 scenario checks; 1 browser-only check covered by a live test.

**Tests:** 23/23 mocked e2e, 19/19 live e2e, 12/12 new unit tests.

**Operating mode throughout:** deterministic, using direct lookup. The Anthropic account still has no credit, so no AI narrative was produced in this phase. The AI path is tested with mocked providers only.

## 1. Existing implementation audit (before this phase)

- **Engines reused, not changed:** readiness, delivery reconciliation, coordination status, requirement runs, equipment intelligence, the knowledge graph and responsibilities, and model indexes and findings.
- **How reports read the engines:** through the 23 read-only Ask the Twin tools (Phase 5.1–5.3), the same tools the conversation uses.
- **Already available:**
  - `pdfkit`, `exceljs`, `jszip` and `nodemailer` were installed.
  - No Word library: **Word is written as Office Open XML directly** (`render/docx.mjs`).
  - Seagirt's Gmail module (sign-in, send-only scope, idempotent send with audit) was reused **unchanged**.
- **Gaps found:**
  - The draft editor showed two long notices.
  - There were no report, snapshot or file stores.
  - There was no BEP document; the "BIM Execution Plan" folder holds only a README.
  - Document coverage is 17 of 72 documents searchable.

## 2. Reporting architecture

```
request (Ask the Twin tool · hub "Generate report" · preview edit)
  → engine.scopeOf      template, period, assessment date, disciplines, floor, records, sections, audience, formats
  → sections.mjs        one function per section, calling the existing tools (complete lists, max 2000 rows, disclosed)
  → engine.assemble     deterministic summary (or AI summary only if every number is a fact), action register,
                        evidence appendix (E1…), limitations (data quality and document coverage with real figures),
                        provenance, readiness snapshot and comparison for readiness templates
  → store               pi_reports (immutable revisions), pi_report_files (sha256), pi_snapshots, pi_comm_drafts
  → render              pdf.mjs · xlsx.mjs · docx.mjs from the same report object
  → comms.mjs           drafts (record or report), .eml, Gmail adapter
```

**Files**

| Area | Files |
|---|---|
| Server, reports | `server/reports/`: `engine`, `sections`, `templates`, `snapshots`, `files`, `comms`, `routes`, `gmailBridge`, plus `render/{pdf,xlsx,docx}` |
| Server, Ask the Twin | `server/ask/reportTools.mjs` |
| UI | `src/reports/`: `reportPreview.js`, `commEditor.js`, `reports.css` |
| Wiring | `intelligence.mjs` (routes and facade), `api.mjs` (`gmailAccess`), `vite.config.js` (composite Gmail adapter), `store.mjs` (4 tables, per-project, removed with the project) |

**HTTP routes**
- `/intel/reports` (templates, generate, revise, export, model-snapshot, files, snapshots and compare)
- `/intel/comms` (create, get, put, copy, eml)

## 3. Template registry

23 templates on one framework (`TEMPLATE_VERSION pi-report-templates/1`). Every role has a primary template.

| Role | Templates |
|---|---|
| Project Manager | weekly-readiness, critical-blockers, management-summary |
| BIM Manager | bim-quality, model-acceptance, requirement-compliance |
| Information Manager | information-delivery, information-exchange, information-governance |
| BIM Coordinator | bim-coordination, coordination-agenda, finding-detail |
| Document Controller | document-review, overdue-documents, document-versions |
| Design Engineer | engineering-gaps, equipment-completeness, schedule-vs-model, technical-clarification |
| BIM Modeller | modelling-tasks, model-corrections, element-validation |
| Any | readiness-comparison |

Each template declares its roles, sections, optional sections, formats, filters, audience and sources. Words such as "BIM quality report" or "meeting agenda" pick a template.

## 4. Data collection

- **37 sections**, each a small function over the existing tools. No readiness, delivery, validation or equipment value is recalculated.
- **Rows and status:** rows carry `_status` for colouring. Text never changes meaning: forecast-late is not overdue; a computed intersection is not a confirmed clash; a draft rule has no result.
- **Failed lookups:** a failed lookup makes the section "could not be collected" and adds an "Incomplete" limitation. It is never shown as empty (a defect found and fixed during evaluation).
- **Action register:** recommended actions come from the engines, and proposed actions are labelled "requires confirmation". Owners and dates appear only where documented; otherwise "Not established" or "no documented required date".

## 5. Historical snapshots and weekly comparison

**What a snapshot holds**
- The engine's assessment at a real capture time: assessment context, rule set, every activity with its status and outstanding prerequisites, delivery states, validation results, model versions and source registers.
- A fingerprint over all of these.

**When snapshots are made**
- On "capture" (API, Ask the Twin, `readiness_history`) and whenever a readiness template is generated.
- An identical assessment is stored once. Retention is the newest 200 per project.
- Never back-dated: capture time is the wall clock; assessment date is the engine's.

**Comparison**
- The latest snapshot is compared with the previous one that has the same rule set and scope.
- **Differences are explained first:**
  - rules changed;
  - different horizon;
  - different scope;
  - source data changed;
  - different assessment date;
  - identical.
- **Then transitions:**
  - newly blocked, newly at risk, became ready, other changes, unchanged;
  - entered or left the horizon, removed from source;
  - new or resolved prerequisites;
  - delivery, model-version and validation changes.
- Without a comparable earlier snapshot it says **"No comparable previous assessment is available."**

**Starting state.** Riverside's history starts with this phase's real captures, dated 2026-12-08. The comparison sample (12) and recording 4 use a labelled **controlled test change** of the Northgate TEST fixture.

## 6. Exports (inspected, not just produced)

### PDF (pdfkit)
- Navy cover band with the brand mark; metadata (report id, revision, scope, data freshness, mode, template); demonstration-data banner.
- KPI tiles; vector bar and stacked charts with a colour legend.
- Tables wrap, break across pages and repeat their header. IDs are never split.
- At most 8 columns on paper (the most informative); the others are named as "also in the Excel export".
- Model views with captions (model, version, element GlobalIds, status, capture time, legend); action register; limitations; evidence appendix.
- "Page X of Y" footer.
- Inspected with pdf.js text extraction and page renders.

### Excel (exceljs)
- **Sheets:** Summary; one sheet per table, holding every row; Action Register; Model Snapshots; Evidence; Limitations; Report Metadata.
- **Layout:** frozen headers, auto-filter, widths, real numbers and dates, units in headers, missing values left empty.
- **Formula injection:** text starting with `= + - @` or a control character gets the Text format, and the stylesheet entry carries `quotePrefix="1"`. No formula cell is written; tests check the XML.

### Word (OOXML via jszip)
- Title, metadata and demonstration banner; editable narrative.
- Tables with repeating header rows (`w:tblHeader`) and cells that do not split; chart data as tables; embedded model-view images; action register; limitations; evidence.
- Limitations: no chart images and no page-number field (see §11).

### Downloads
- Random file ids (`F-<24 hex>`), looked up in **this project's** table.
- The rights of the generating session are required. The sha256 is checked before serving.
- Headers: `attachment`, `no-store`, `nosniff` and a sandbox CSP.

## 7. Communication framework

### One draft model, `PIC-…`, stored per project
- **Record drafts:** the existing knowledge draft builder (information, review reminder, coordination, correction, clarification, resubmission, recovery, escalation, submission, acknowledgement).
- **Report drafts:** distribution, management escalation, coordination review request, meeting agenda, and meeting invitation (date, time and attendees "to be agreed").

### Recipients
- Proposed only from documented responsibilities: the record's provider or responsible role and escalation route, the persona mapping of the chosen role, and documented responsible parties in the report.
- **A simulated or undocumented contact is never filled in as an address.** A documented real address is pre-filled only for a session with rights.

### The draft editor
- **Shared, extended:** it replaces the earlier editor everywhere (workspace, investigation, equipment, knowledge, Ask the Twin).
- **Recipients:** the two long notices are replaced by one line, for example "Proposed from project documents: Structural BIM lead (no person documented). Check before sending."
- **Fields and attachments:** To/CC/BCC; checkboxes for the report's real files.
- **Actions:**
  - **Copy**;
  - **.eml** (an editable draft with `X-Unsent: 1` and the real attachments);
  - **Connect Gmail / Send with Gmail**.

### Gmail (decision: "send after confirmation")
- The same sign-in, send route, audit and rules as Seagirt (`/api/gmail`). `server/reports/gmailBridge.mjs` routes `PIC-` ids to Project Intelligence and every other id to Seagirt, unchanged.
- **Send** opens a confirmation listing From, To, CC, BCC, subject and attachments. Demonstration data needs an explicit acknowledgement (or `GMAIL_TEST_RECIPIENTS`).
- **Once only:** an idempotency key per confirmation; a sent draft is locked ("New draft from this").
- **No automatic sending:** the assistant never sends. "Send it" returns a draft and says so.
- **Testing:** with fake Google clients (unit) and mocked routes (e2e). **No real email was sent.**

## 8. Security model

- **Per-project scoping:** every route uses `x-pi-project`. Report, file, draft and snapshot ids are looked up only in that project; another project's id returns 404.
- **Rights:**
  - Rights come from the server (`canConfigure`); the role is a perspective.
  - Reports, files and snapshots made with configuration rights are hidden from, or refused (403) to, sessions without them, including after a permission change.
  - Contacts are redacted without rights.
- **Downloads:** no path ever comes from the request, and the checksum is verified (§6).
- **Prompt injection:** project text is data. The AI summary prompt receives facts as JSON; a summary with a number outside the facts is rejected. Drafts are plain text; subjects lose CR and LF (no header injection).
- **Spreadsheets:** formula injection is neutralised (§6).
- **Secrets:** the throw-away `PI_ADMIN_KEY` used for the screenshots is in the session scratchpad only.

## 9. LLM operating modes

| Mode | When | Disclosure |
|---|---|---|
| Deterministic (default) | Always, unless `PI_REPORT_AI=on` | "Deterministic summary assembled from the report facts (no AI)"; provenance "deterministic (no AI)" |
| AI-assisted narrative | `PI_REPORT_AI=on` and a working provider | "AI-written summary (numbers checked against the facts)", with the model name. Used only if every number is a fact. |
| AI rejected or unavailable | A number outside the facts, or a provider error | Falls back to deterministic and says why ("AI summary was rejected…", "AI unavailable: …") |
| User-edited | A narrative saved in the preview | "Edited by the user: … not a verified system conclusion"; the figures are unchanged |

Ask the Twin labels its answers "Direct lookup (rule-based, no AI)" or "AI-assisted investigation". The report tools work in both modes; the model can call `generate_report`, `revise_report`, `export_report`, `draft_communication`, `readiness_history` and `list_reports`.

## 10. Performance (dev server, direct mode, Riverside · VTT; `performance.json`)

**Generation** (23 templates × 3 runs)
- Median of medians: **176 ms**; fastest 28 ms.
- weekly-readiness: 1.3 s.
- critical-blockers: 1.5 s. Both spend their time in "outstanding prerequisites", which investigates each activity.

**Other operations**

| Operation | Time |
|---|---|
| Export, per file | 4–34 ms (PDF 13–32 KB, Excel 13–26 KB, Word 6–38 KB) |
| Conversation turns | Generate 1.36 s; revise with new filter 1.2 s; add section 0.24 s; shorten 0.09 s; export 0.12 s; draft 0.07 s |
| Model view capture (browser) | About 7 s (navigate to Models, isolate, frame, settle the highlight, capture, restore, return) |

## 11. Known limitations

**Not exercised in this phase**
- **No AI narrative** was produced (no credit). The AI path is covered only by mocked provider tests.
- **Gmail** was not exercised against Google. Notes for a real test:
  - The Google client's registered redirect in the README is for port 5188.
  - `GMAIL_TOKEN_ENCRYPTION_KEY` and `GMAIL_TEST_RECIPIENTS` are not set locally.
  - Seagirt's rules apply unchanged.

**Formats**
- **Word** has no chart images (chart data appears as tables) and no page-number field. The PDF carries both.

**Model views**
- Captured in the browser only (the server has no renderer).
- Record views isolate the record's elements (surrounding geometry would hide them) and need a confirmed mapping or a finding highlight. "Current view" needs an open model.

**Identity and rights**
- No signed-in user identity (application-level Autodesk access). Reports record the role perspective; the Gmail audit owner is a session hash.
- The rights model is coarse: configuration rights or none.

**Data limitations**
- Riverside history starts at this phase's captures.
- Restricted documents could not be shown positively (the fixture has none).
- Unconfirmed deliverable ↔ file mappings are a column, not a separate section.
- Readiness reports take 1.3–1.5 s because outstanding prerequisites are investigated activity by activity.

**Not done**
- **EC2:** the deployed server (`shared/server/liveDc`) is not wired for these routes. Nothing was deployed.

## 12. Phase 5.5 extension points

- **Templates:** a new template is a `t(...)` entry plus optional section functions. Sections are reusable by any template.
- **Narrative:** an approved LLM provider (Claude on Bedrock, per the 5.3 assessment) plugs into `aiProvider`. The number check stays.
- **Scheduled reports:** `generate` + `exportReport` + a draft. Sending still needs a person's confirmation.
- **Comparison:** snapshots can be compared by date range, and by discipline once enough history exists.
- **Comments:** user comments and review notes per revision (`pi_reports` is immutable; annotations would be a new table).
- **Speed:** cache per-activity investigations for the readiness sections.

## 13. Deliverables

| Path | Contents |
|---|---|
| `docs/phase5.4-evaluation/` | README, final run (results.md/.json, requests.jsonl, performance.json) |
| `docs/phase5.4-sample-reports/` | The 15 requested samples, 20 files (PDF, Excel, Word, .eml + .txt drafts); 12 is a labelled controlled test |
| `docs/phase5.4-screenshots/` | 15 views as listed in the brief |
| `docs/phase5.4-recordings/` | 4 WebM recordings |
| Tools | `tools/pi-report-eval-5.4.mjs`, `tools/pi-phase5.4-screenshots.mjs` |
| Tests | `tests/reports54.test.mjs`, `e2e/reports.live.spec.ts`; additions to `e2e/projectIntelligence.spec.ts` and `e2e/workspace.live.spec.ts` |
