# Phase 5.1: Ask the Twin, conversational foundation (interim report)

**Status: implementation complete; live evaluation incomplete.** Nothing is committed or deployed.

**What blocked the live evaluation:** the Anthropic account behind the configured key (`ASK_TWIN_ANTHROPIC_SECRET_NAME`) ran out of credit during the first live run. Every request after that returned "Your credit balance is too low to access the Anthropic API".

| Live run | Turns | Result |
|---|---|---|
| First development check (`phase5.1-evidence/live-manual-run-0.md`) | 5 | One multi-turn conversation |
| Evaluation run 1 (`phase5.1-evidence/live-eval-run1.*`) | 9: Scenario A (6), Scenario B (3) | All 13 checks on these turns passed |

**Not yet run** (they need provider credit):
- the remaining live scenarios: B4–6, C, D, E, F, G, H, I, J and the paraphrases K;
- 11 of the 15 conversation screenshots.

Both commands are ready (section 9).

## 1. What was inspected and reused

| Existing component | Decision |
|---|---|
| `shared/server/ai/modelProvider.mjs` (Anthropic SDK provider, replay and recording providers, typed errors) | **Reused directly**, not modified |
| Key handling of the Project Intelligence AI features (`ANTHROPIC_API_KEY` or the `ASK_TWIN_ANTHROPIC_SECRET_NAME` secret read server-side) | **Reused** (same sources, read on first use, never logged) |
| I-595 orchestrator (`projects/i595/server/ask/`) | **Pattern reused, code not imported:** a bounded tool loop, labelled lookups, actions accepted only when a lookup this turn produced them, one log line per turn. Its tools, prompt and map actions are I-595-specific. |
| Seagirt conversation | Not reused: its tools run in the browser; this phase requires server-side tools. |
| Readiness engine (`context()` / `assessReadiness`), workspace projection (`workspaceFacts`/`workspaceView`/`workspaceItem`), knowledge graph (`resolveRecord`, `roleProfile`, `peopleFor`, `blockerContext`, `draft`), coordination status (`coordinationState`), confirmed highlights (`highlightFor`), model store, ACC inventory | **Reused as tools** through one read-only facade (`askFacade` in `server/intelligence.mjs`). Nothing is recomputed. |
| Draft editor (`openDraftEditor`), navigation configuration (`ENTRIES`/`HUBS`), federated viewer | **Reused** by the panel's actions |
| MCP server | Not assumed and none exists. Tools run in-process. |

## 2. Architecture (the five layers)

```
A  src/ask/askTwin.js (+ starters.js, askTwin.css)       header button · docked panel / expanded workspace (one conversation) · SSE progress ·
                                                         structured rendering · validated actions · copy · retry · stop · new conversation
B  server/ask/routes.mjs + state.mjs                     session (HttpOnly cookie) · conversation per (project, session) in SQLite ·
                                                         validated context (role, discipline, screen, selection, assessment, ACC) ·
                                                         bounded state: focus, entities, result sets, responsibilities, last draft, older turns
C  server/ask/orchestrator.mjs + prompt.mjs              bounded tool loop (6 rounds, 12 s per tool, 120 s per run, cancellation) ·
                                                         answer through the `respond` tool · validation of refs / ids / actions
D  server/ask/tools.mjs + search.mjs                     tool registry (9 read-only tools) · schema validation · project scope · evidence
E  respond schema + panel renderer                       short / status / KPIs / records / table / clarify / missing / refusal ·
                                                         actions · sources · follow-ups (extensible: charts, diagrams, reports)
```

**Model:** `claude-opus-5-5`, effort medium (`PI_ASK_MODEL`, `PI_ASK_EFFORT`). Set `PI_ASK=off` to disable, `PI_ASK_REPLAY` or `PI_ASK_RECORD` for recorded runs. This model rejects forced `tool_choice`, so tool choice is automatic. A plain-text reply is nudged once to use `respond`; if that fails, it is kept and marked as not citing its lookups.

## 3. Tool registry

Each tool declares a name, description, input schema (validated server-side), output shape, permission, scope (the request's project), limits and handler. The registry has no SQL, file, URL or free-form API access, and no tool writes anything.

| Tool | Engine reused | Notes |
|---|---|---|
| `search_project` | records, requirements, ACC inventory, equipment records, project roles, model elements (on request) | Generic AEC normalisation: storeys ("second floor" / "Level_02" / "L2"), trades and disciplines, IFC class words, dates. Ranked candidates with what matched, and an `ambiguous` flag. |
| `get_readiness` | readiness assessment | Date, horizon, counts, activities with blockers, risks, owner and the engine's recommended action |
| `investigate_activity` | assessment + projection + knowledge | Prerequisites with gate, release condition, required-by and recovery dates, coordination review state and evidence currency; successors as potential impact; escalation; model-mapping status |
| `get_role_priorities` | workspace projection | priorities / waiting_for_others / waiting_on_me / overdue / upcoming; persona mapping state |
| `get_responsibilities` | knowledge graph | Responsible, providers, receivers, accountable, reviewer, escalation, validation state, sources. Contacts only with configuration rights. |
| `get_coordination_findings` | coordination status (Phase 3.1) | Geometry kept separate from engineering review; elements, classes, activities and gates |
| `get_record_evidence` | `workspaceItem` | Register row, provenance, ACC document (name and version), currency (superseded / unverified / simulated / synthetic), source text |
| `prepare_draft` | the existing draft builder | Editable and never sent. Recipients only from documented roles; an empty To field is explained. |
| `describe_model_element` | model store and index | Class, name, tag, storey, property sets (truncated) and the records that reference the element |

**Actions are built by the tools** from real records: `navigate` (an entry of the central navigation; the shell resolves the role's workspace and tab), `highlight` (only when `highlightFor` has confirmed elements), `select_element`, `open_draft`, `open_document`. The model can only choose action ids (A1…) from this turn's lookups. The panel reports what actually happened: for example "Highlighted 2 confirmed elements", or the banner text when that fails.

## 4. Conversation state and context

- **Structured state:** current focus ("it"), entities with ids, kinds, titles and turn, named result sets in display order ("these", "the first one"), resolved responsibilities, last draft and role changes.
- **Bounded history:** the last 4 turns verbatim but clipped. Older turns are compressed deterministically (no model call) into one line each that keeps every record id, so identifiers are never paraphrased away.
- **Screen context:** the panel sends the navigation entry and tab, the selected record ids from the URL state, and the viewer's selected element. The server checks every id against the project. An invalid selection is ignored and noted, never guessed from labels. An explicit reference in the question wins over the screen; a changed screen is flagged.
- **Roles:** the role is validated against the seven perspectives (an unknown role falls back to Project Manager). The persona mapping state (confirmed / suggested / unmapped) is passed, so personal-responsibility questions on an unmapped perspective are explained.

## 5. Security model

- **Server-side only:** model calls, keys and tools run on the server. The browser sends a question and context ids.
- **Project isolation:** conversations are keyed by project and session. A conversation id from another project or session returns 404.
- **Permissions:** contact details, restricted documents and evidence follow the server's configuration check on every request; the role selector grants nothing. Each turn records the rights it was answered with; read back without those rights, its content is hidden (ids kept).
- **Prompt injection:** tool results are labelled as data, and the prompt says to ignore instructions in them. More importantly, the model cannot create actions, sections or tools: only server-built actions survive, and unknown tools return `UNKNOWN_TOOL`. Tested with an injected record.
- **Unsupported operations:** approve, confirm, assign, close, modify and send have no tool, so they cannot be executed. The prompt makes the assistant say so and offer a draft or an investigation instead.
- **Logging:** `ask-log.jsonl` holds the project, a hashed session, conversation and turn, role, screen, selection id, tool names with durations, record ids, presentation, grounded flag, action types, model, rounds, tokens, latency and error. It holds no question text, document content or contacts. `GET /intel/ask/log` needs configuration rights.
- **Demonstration only:** the signed-in Autodesk permission audit is still outstanding, so this is not production-ready user-level authorisation.

## 6. Tests

| Suite | Result |
|---|---|
| `tests/ask.test.mjs` (new, scripted model, real Riverside · VTT fixture) | **8 / 8** (details below) |
| Project Intelligence unit tests | 149 / 149 |
| Repository unit tests | 3362 / 3363 (the existing I-595 `roadStructureData` failure) |
| Mocked e2e | **19 / 19** (new Ask the Twin UI test below) |
| Live e2e | 14 / 14 |
| Lint / build | 0 problems / passes (33 s) |
| Seagirt, I-595, shared provider | not modified |

`tests/ask.test.mjs` covers:
- entity search over paraphrases;
- schema validation;
- state bounding and id preservation;
- every tool, including readiness regression **25 / 13 / 6 / 4 / 2**;
- CL-042 never shown as a confirmed clash;
- contacts hidden without rights;
- the register value "0 of 71" preserved;
- drafts never sent;
- unknown tool and SQL-like input refused;
- multi-turn focus and result-set resolution, with invented ids, refs and actions dropped;
- refusal;
- persistence;
- session and project isolation;
- permission downgrade;
- injection;
- screen validation;
- provider failure, not configured, plain-text answers marked ungrounded, cancellation.

The mocked e2e Ask the Twin test covers:
- the header entry point, with no sidebar item and no auto-open;
- role and screen starters;
- the structured answer and sources;
- a navigation action;
- screen context following the user;
- the draft editor;
- expand, minimise, close, reload and new conversation keeping or clearing the conversation correctly.

## 7. Live evaluation so far (actual model, actual data)

Evidence: `phase5.1-evidence/live-manual-run-0.md` and `live-eval-run1.md` / `.json` (questions, answers, tool calls with arguments, actions, focus, latency, tokens, checks).

**Scenario A: Project Manager, six turns, all checks passed.**
- "What is blocking construction over the next six weeks?" → `get_readiness(BLOCKED)`: four blocked activities, with the engine's recommended actions.
- "What about electrical installation on Level 2?" → ACT-105 resolved with no id given.
- "Why is it blocked?" → ACT-105 again, without asking; it states that the unreviewed intersections block through the mandatory review and are not confirmed clashes.
- "Which blockers are related to coordination?" → the previous result set filtered to the CL findings.
- "Who is responsible?" → the BIM coordinator, from the responsibility matrix.
- "Draft a recovery request." → editable drafts, not sent.

**Scenario B: BIM Coordinator, three turns, passed.**
- "Show me cable tray and duct intersections on Level 2" → the two unreviewed findings.
- "Are these verified clashes?" → "the overlaps are verified geometrically, not confirmed clashes".
- "Which activities could they affect?" → ACT-105, and ACT-110 as potential impact.

**Latency and tokens:**
- 8–17 s per turn (1–3 model rounds).
- 1.2–1.9 k output tokens per turn.
- 6–13 k tokens read from the prompt cache.

**Improvements made from live testing:**
- forced tool choice is not supported by the model, so the loop uses automatic tool choice;
- draft action labels now name the record;
- `prepare_draft` read the wrong draft fields, which gave an empty preview (found by the UI test);
- billing errors now get a clear message.

## 8. Known limitations

- **Live evaluation incomplete** (provider credit), so Scenarios C–K, I and B4–6 have not been run live yet.
- **Riverside data limits are handled, not resolved:**
  - DI-001's 70 vs 71: the tools return the register value "0 of 71"; the generic re-count of 70 lives in the Phase 2.5.2 evidence, not in a runtime source, so the assistant can report only 71.
  - AF-005 is reported as superseded, with the caveat that system name and formal classification may not be equivalent.
  - The DI-001 → DI-002 → DI-003 chain stays "awaiting engineering confirmation".
- **Model highlighting** opens Models & Documents with the existing confirmed-highlight path. Highlighting inside the workspace's own viewer (coordinator and modeller) and richer visual answers are Phase 5.3.
- **Entity search** is token-based with generic AEC vocabulary; the model does the final reasoning. No embeddings (no ML training).
- **ACC connectivity** in the context is reported by the browser; the last successful sync comes from the server's inventory.

## 9. Completing the live evaluation (needs credit on the provider account)

```bash
# dev server on :5199 (APS_AUTH_MODE=app PI_KNOWLEDGE_AI=on PI_MOCK_ACC=on npx vite --port 5199)
node tools/pi-ask-eval.mjs                                   # Scenarios A–H, J, K (≈ 35 turns)
# Scenario I: restart the dev server with a test PI_ADMIN_KEY, then
node tools/pi-ask-eval.mjs --only I --admin-key-file <file>
node tools/pi-phase5.1-screenshots.mjs                       # the 15 screenshots (1440×900); add "1920 1080" for the large size
```

**Phase 5.2 extension points:** register more tools in `createAskTools` (Requirement Intelligence, Equipment Intelligence, document content, model property queries, version comparison, dependency traversal, reporting). Add presentation types to the `respond` schema and the panel renderer. Add action types to the server-built action list and the panel's `runAction`.
