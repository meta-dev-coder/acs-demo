# Project Knowledge — architecture (Phase 2.3)

Project Intelligence reads a project's own governance documents and turns them into evidence-backed relationships:
who is responsible, who provides and receives information, and what depends on what. Those relationships explain
the readiness engine's blockers. They never silently change them.

```
ACC (linked project) ──► knowledge/routes.mjs  sync: CSV · XLSX · DOCX · TXT (PDF supported, opt-in)
                              │   readAccFile() through the existing APS client (read-only)
                              ▼
                         knowledge/parse.mjs   → located blocks (section › table n, row r · page · paragraph)
                              │
              ┌───────────────┴────────────────┐
              ▼                                ▼
   knowledge/interpret.mjs             knowledge/ai.mjs  (prose only; optional)
   tables recognised by HEADER         shared/server/ai/modelProvider.mjs (Anthropic SDK, structured output),
   SIGNATURE (synonyms), not names      JSON schema, document text = data; verbatim-excerpt validation;
   status: documented / imported        cache by (model, prompt version, text) → status: ai_suggested
              └───────────────┬────────────────┘
                              ▼
                 store.mjs  kg_documents · kg_nodes · kg_relations · kg_evidence · kg_decisions · kg_ai_cache
                 (project-scoped; one relation, many evidence rows; decisions are an append-only audit trail)
                              │
                              ▼
                 knowledge/service.mjs
                   graphState     effective status: documented · imported · ai_suggested · inferred · confirmed ·
                                  rejected · conflict · pending_change · stale; corroboration; version diffs
                   discrepancies  documents vs the project's records (never applied)
                   resolveRecord  responsible / accountable / provider / receiver / reviewer → people (or
                                  "Contact not established"), procedure, escalation, reporting line
                   traverse       upstream / downstream over knowledge + register links
                   derivedRecords ONLY confirmed dependencies → prerequisite links / upstream inputs
                              │
                              ▼
   intelligence.mjs context()  records + derivedRecords → readiness engine (unchanged)
   /intel/activities/ID        + knowledge blocker context (root cause, provider, receiver, escalation)
   /intel/knowledge/*          documents · summary · organisation · roles · dependencies · queue · decisions ·
                               versions · resolve · draft · export
```

## Rules

- **Untrusted input.** Document text is delimited and labelled as data. The system prompt says instructions inside it
  are not followed. The model has no tools and no database access. Its output must match a schema. Every
  relationship must quote a span that exists verbatim in the cited paragraph.
- **AI is a suggestion.** `ai_suggested` relationships are shown, not used. Only a person with configuration rights can
  confirm, reject or correct them, and each decision is recorded with who, when and a note.
- **Engineering dependencies need an engineer.** A dependency whose basis in the project records is "Engineering
  workflow (inferred)" stays an unverified engineering dependency, even when a governance table lists it.
- **Conflicts are shown, not resolved.** A slot that takes one answer (who is responsible for X; who is accountable)
  with different answers from different documents is a conflict. Several people holding a role in one document is
  an ambiguity.
- **No invented people.** A role without an assigned person resolves to "Contact not established". The ACC uploader is
  recorded as the uploader, never as author, reviewer or responsible engineer.
- **Contacts are access-controlled.** E-mail addresses are returned only to users with configuration rights.
- **Versions.** A new document version is processed incrementally. Unchanged versions are skipped, and AI results are
  cached. Added and removed relationships become a pending change. Until it is accepted, the earlier assignments stay
  in force and readiness is unchanged. Rejecting a change keeps the earlier values explicitly. Confirmed relationships
  are never overwritten; they are flagged if their source changes.
- **Readiness.** Only confirmed dependencies reach the engine:
  - an activity's dependency becomes a prerequisite, with the gate chosen at confirmation;
  - a deliverable's or input's dependency becomes an upstream input.

  Unknown evidence still never passes. No delay in days is calculated.
- **Drafts only.** Information requests are drafts. Nothing is sent.

## Configuration

| Variable | Meaning |
|---|---|
| `PI_KNOWLEDGE_AI=on` | Enables AI extraction. The key comes from `ANTHROPIC_API_KEY`, or from `ASK_TWIN_ANTHROPIC_SECRET_NAME` read through the AWS CLI on first use, never logged. |
| `PI_KNOWLEDGE_MODEL` | Model. Default `claude-opus-5-5`. |
| `PI_KNOWLEDGE_EFFORT` | Effort. Default `medium`. |
| `PI_KNOWLEDGE_REPLAY=<file>` | Replays recorded responses. |
| `PI_KNOWLEDGE_RECORD=<file>` | Records live responses. |

## Tests

- `tests/knowledge.test.mjs` (10 tests) covers:
  - parsing and signature recognition;
  - AI validation;
  - scenarios A–F with a mocked model, and G together with B;
  - contact privacy, isolation and the readiness bridge.
- `e2e/workspace.live.spec.ts` covers Project Knowledge on the live server.
- The live AI responses of the first run are in `scenario/knowledge-tests/ai-recording-p01.json`.

## Phase 2.3.1 additions

The architecture is the same; the changes are targeted. Details are in `phase2.3.1-report.md`.
- **Documents and classification**
  - Classification rules decide which documents are read: governance, historical, engineering or ignore, optionally
    marked restricted or simulated. They are audited and edited by an administrator. PDFs are discovered.
  - A historical register is shown with the status `reference` and never changes what current documents say.
- **Versions and evidence**
  - Version changes include **attribute changes**, such as a new required-by date. They are pending until accepted.
  - Node attributes merge deterministically: a blank value never overrides a stated one.
  - AI results of a document version are kept when AI does not run or fails, and the document says so.
- **Validation**
  - **Group membership** is a candidate, `inferred`, until a document states it or a person confirms it. Only then does a
    role inherit the group's reporting line.
  - Reporting lines are shown by scope, and an unknown line is stated.
  - **Location aliases** ("Level 2" = "Level_02") are proposed with the model's storey elevation. Only a validated
    alias settles a floor-name discrepancy.
  - A **prepared review** and **batch decisions**: every item gets its own audit row with the batch id. A correction can
    change the type, for example *confirms*, or turn a relationship into a governance **policy** (`policy_requires`).
- **Access**: e-mail addresses are removed from every response for users without configuration rights. Restricted
  documents are hidden. Export needs configuration rights.
