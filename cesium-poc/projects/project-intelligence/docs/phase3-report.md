# Phase 3: Role-based Project Intelligence and actionable workspaces

**Status:** complete and waiting for review. Nothing is committed or deployed.

**Data:**
- Riverside · VTT-reconciled is the scenario project, assessed on 12 Dec 2026 over the next 6 weeks. It is used read-only.
- The dynamic tests run in isolated test projects: `riverside-kg-test` and `northgate-test`.

**Not done, by instruction:**
- Pending validations: none was confirmed.
- ACC documents and VTT models: not modified.
- Emails: none sent.

## 1. Summary

**My Workspace** is a single shared screen. It answers "what needs my attention, why, who is involved, and what do I do next?" for seven roles.

All seven roles read **one set of work items**, which the server derives from engines that already existed:
- the readiness assessment;
- the knowledge graph (responsibilities, exchanges, validation state);
- the delivery state;
- the approved requirement findings and equipment gaps;
- the validation queue.

Phase 3 adds no database, no readiness calculation and no score. A role is a **perspective**: it changes what is shown first and which actions are offered. It never changes the facts, and it never changes what a person may see or do.

| Check | Result |
|---|---|
| Seven role workspaces, from the same items | 67 distinct items. 29 appear in more than one perspective, with identical status, dates, priority and responsibility. |
| Riverside · VTT baseline | 25 activities: 13 pass, 6 at risk, 4 blocked, 2 insufficient evidence. **Unchanged.** |
| Validation queue | 14 AI suggestions, 16 memberships, 5 aliases and 2 inferred dependencies, all still unconfirmed. **Unchanged.** |
| Project Intelligence unit tests | 125 / 125 (13 new) |
| Repository unit tests | 3338 / 3339. The one failure is the existing I-595 `roadStructureData` test, unchanged. |
| Browser tests | Mocked 16 / 16. Live 14 / 14 (a new Phase 3 test covers all 7 roles). |
| Lint (`src`, `server`, `tests`) | 0 problems |
| Production build | passes (29 s) |
| Project-agnosticism audit (42 checks) | 30 works / 4 partial / 3 fails / 5 not supported, the same as Phase 2.5.2 |
| I-595 and Seagirt | load with no page errors (screenshots 25 and 26). No file changed. |

## 2. Architecture

```
records · readiness assessment (window) · knowledge graph · delivery · equipment gaps · validation queue
        │   (existing engines: assessReadiness, context(), resolveRecord/traverse/dependencyEdges, queueOf, gapsFor)
        ▼
server/workspace/projection.mjs
  projectWorkItems(facts)   → work items, stable ids WI-<kind>-<id>, ordered reasons (no score)
  annotate(item, role, persona, discipline) → relevance · mine / receiving · actions  (or null: not in this perspective)
  waitingViews(items, persona)              → waiting for others / others waiting for me (documented exchanges only)
  roleKpis(role, items, all, ctx)           → 5 counts per role, each listing its item ids
        ▼
GET /intel/workspace?role=&discipline=&acting=&<assessment params>     (read-only)
GET /intel/workspace/items/:id                                         (item + record provenance + ACC document + model + blocker context)
        ▼
src/views/workspace.js   (assessment toolbar, KPI row, list, selected priority, tabs, dependency chain; viewer only on the Model tab)
```

**Reused:**
- `assessReadiness` (through `context()`): the activities and prerequisites, with gate, classification and mapping source.
- Knowledge service:
  - `resolveRecord` for the responsible party, providers, receivers, contacts and procedure;
  - `traverse` and `dependencyEdges` for upstream and downstream;
  - `queueOf`, newly exported, for the governance items and for the relations still awaiting engineering confirmation;
  - `blockerContext`;
  - `draft`, which now takes a draft type.
- Equipment: `gapsFor`, newly exported.
- Highlighting: `highlightFor` (the same confirmed-element lookup as Models & Documents).
- UI: `mountAssessmentToolbar`, `dependencyChain`, `segmented`, `pill`, `createDrawer`, `mountViewerPanel`, and `openDraftEditor` (now with a `type`).

**Added:**
- Server: `server/workspace/projection.mjs`.
- Server changes:
  - two routes and `workspaceFacts / persona / workspaceView / workspaceItem` in `server/intelligence.mjs`;
  - the draft types in `server/knowledge/routes.mjs`;
  - the `peopleFor` export in `server/knowledge/service.mjs`;
  - the `gapsFor` export in `server/equipment/routes.mjs`.
- UI: `src/views/workspace.js`, with CSS in `views.css`.
- Navigation: the `workspace` entry in `src/model/roles.js` (first in the navigation; unknown section ids still open the Overview).
- Shell (`src/piDemo.js`): registers the view; workspace parameters are cleared on a project or role change.

**Project independence:**
- The persona is worked out from the role names in the project's own documents and registers. Generic patterns such as "bim manager", "coordinator", or "design / engineer, but not BIM / modeller / package / …" can be overridden per project with the setting `workspace.personas`.
- The discipline lists come from generic AEC vocabulary.
- The new code names no project, file, person, record id, dependency chain, KPI value or period. A grep for Riverside / VTT / DI-00x / ACT-1xx / CL-04x / Demo contact / Office_concrete / "6 weeks" in the two new files finds nothing.
- The Northgate test project (different terminology) gets its own seven workspaces with no Riverside data (test 12).

## 3. The seven workspaces: role-to-capability matrix

| Role (perspective) | Project roles it acts for (Riverside, from its documents) | Items shown | Actions (navigate · draft · model) |
|---|---|---|---|
| Project Manager | Construction manager, the package managers (10 roles) | Activities needing intervention. Overdue mandatory prerequisites of upcoming activities. Procurement that blocks or puts activities at risk. | Investigate activity / View root blocker · Draft recovery request, Draft escalation |
| BIM Manager | BIM manager | Model findings (approved-rule checks). Model deliverables. Information-quality gaps. | Inspect finding · Draft correction request · View affected elements |
| Information Manager | Information manager | Deliverables (MIDP/TIDP). Cross-team information exchanges. Governance items awaiting validation. Information gaps. | Investigate deliverable, View information dependency, Open validation queue · Draft information request |
| BIM Coordinator | BIM coordinator (SuperDNA) | Coordination findings (computed clashes). Modelling tasks waiting on a clash. | Inspect finding · Draft coordination request · Highlight both elements |
| Document Controller | Document controller | Document reviews (routing, missing acknowledgements). Outstanding or overdue submissions. | View review responsibility, Investigate deliverable · Draft review reminder, Draft resubmission request |
| Design Engineer (+ discipline) | Electrical: Electrical design engineer / lead / engineer of record | Inputs it owes. Inputs it waits for. Its technical reviews. Discipline information gaps. | View required input, Investigate dependency · Draft information request |
| BIM Modeller (+ discipline) | Electrical: ELE BIM modeller, Electrical BIM lead, Electrical BIM modeller | Assigned modelling tasks. Model corrections in its discipline. | View affected elements · Draft clarification request · Identify responsible engineer |

**Narrowing a perspective:**
- **Acting as:** narrows to one project role. The list offers only the project's own role names that match the perspective.
- **Discipline:** offered for every role, preselected for the Design Engineer and BIM Modeller. A discipline the project does not use is labelled "(not used by this project)" and gives an explained empty state (screenshot 24).
- **Assessment toolbar:** the date and period come from the shared toolbar. A change is recalculated by the server.

## 4. KPI definitions and sources

Each KPI is a count of work items. Clicking it filters the list to exactly the items behind the count (the server returns their ids). Two KPIs count other things:
- "Models with open findings" counts models, and lists the findings behind them.
- "Deliverables waiting on inputs" counts deliverables, and lists the inputs they wait for.

No value is fixed. The Riverside values below are as of 12 Dec 2026, 6 weeks.

| Role | KPI | Definition (source) | Riverside |
|---|---|---|---|
| PM | Activities needing intervention | Activities not PASSES in the window (readiness assessment), "of N upcoming" | 12 of 25 |
| | Blocked activities | status BLOCKED (assessment) | 4 |
| | Activities at risk | status AT_RISK (assessment) | 6 |
| | Overdue mandatory prerequisites | the PM's items past their due date (register date vs assessment date) | 1 |
| | Insufficient evidence | status INSUFFICIENT_EVIDENCE (assessment) | 2 |
| BIM Manager | Open model findings | open audit findings (model audit register and approved-rule findings) | 10 |
| | Correction requested | findings whose status is open or correction | 10 |
| | Manual review | findings needing manual review | 0 |
| | Models with open findings | distinct models among them | 5 |
| | Information-quality gaps | confirmed equipment gaps (approved requirements) | 0 |
| Information Manager | Deliverables outstanding | not accepted (MIDP/TIDP and delivery state) | 17 |
| | Overdue deliverables | past the due date | 15 |
| | Pending information exchanges | design inputs not approved (design input register and knowledge graph) | 4 |
| | Deliverables with insufficient evidence | delivery state unknown, not found or insufficient | 10 |
| | Governance items to review | non-empty validation-queue categories (Project Knowledge) | 5 |
| BIM Coordinator | Open coordination issues | not verified closed (coordination register, computed clashes) | 6 |
| | Computed, unreviewed | evidence status "Computed – unreviewed" | 6 |
| | Verified unresolved clashes | verified but not closed | 0 |
| | Linked to upcoming activities | issues that are prerequisites of activities in the window | 6 |
| | Awaiting resolution evidence | marked resolved, pending verification | 0 |
| Document Controller | Documents awaiting review | reviews pending, in review or not started (document review register) | 4 |
| | Overdue reviews | past their due date | 0 |
| | Outstanding submissions | overdue or revision-pending deliverables | 17 |
| | Acknowledgements missing | reviews with acknowledgement "No" | 2 |
| | Returned or rejected | review status returned or rejected | 0 |
| Design Engineer (Electrical) | My responsibilities | items whose documented responsible party is one of the persona's project roles | 6 |
| | Inputs I am waiting for | inputs whose documented receiver is the persona | 1 |
| | Overdue inputs | its design inputs past the required-by date | 3 |
| | Deliverables waiting on inputs | deliverables downstream of its open inputs | 2 |
| | Technical reviews pending | its document reviews | 3 |
| BIM Modeller (Electrical) | Assigned modelling tasks | modelling tasks assigned to the persona (modelling task register) | 4 |
| | Model corrections | findings owned by the persona | 3 |
| | Waiting for information | its tasks with a "waiting for" entry | 2 |
| | Unassigned model findings | discipline findings with no modeller | 0 |
| | Tasks ready to proceed | its tasks waiting for nothing | 2 |

The mockup shows "Waiting for inputs" and "Teams waiting on me" as KPI cards. To keep five KPIs per role, these two counts are on the list's view switch instead: **My priorities · Waiting for others · Waiting on me**. For the Design Engineer, "Inputs I am waiting for" is also one of its KPIs.

## 5. Prioritisation logic

The priority is an **ordered list of reasons**, each taken from a documented date, a validated link or a status. There is no score, no probability and no AI.

| Tier | Reason (first that applies sets the tier; all are listed) | Source |
|---|---|---|
| 1 | **blocks** activity X (gate, planned start): a prerequisite classified `blocker` by the readiness engine | assessment prerequisites (explicit / validated links only) |
| 2 | **overdue** by n days (due date) | register date vs assessment date |
| 3 | **puts** X **at risk**: prerequisite classified `risk` or `unknown` | assessment |
| 4 | **due** in the assessment period (in n days / on the assessment date) | register date and the period's end |
| 5 | other open work | none |

Extra reasons are listed but do not change the tier:
- "**may affect** X **through a dependency awaiting confirmation**": a downstream activity reached only through knowledge-graph links that are inferred or AI-suggested.
- "high severity".

**Sorting** is by tier, then the earliest of the due date and the linked activities' start, then the id. The order is deterministic: unit test 1 checks it, and that ids are stable.

**Activity readiness items** take their status directly from the assessment:
- BLOCKED → tier 1;
- AT_RISK → tier 3;
- INSUFFICIENT_EVIDENCE → tier 4.

**Unconfirmed relationships** never become blockers. DI-001 is tier 2 (overdue by 11 days), not tier 1. Its link to DI-002, DI-003 and MT-011 is shown as "awaiting engineering confirmation", both on the list and on the dependency chain.

## 6. Cross-role scenario (Riverside · VTT, read-only)

`docs/phase3-evidence/cross-role-summary.json` and `workspace-*.json` hold each role's full response.

**HVAC equipment schedule (DI-001: electrical input power and voltage missing):**
- **Design Engineer, Electrical:** sees it under **Waiting for others**:
  - from the Mechanical design lead (Demo contact 22, simulated), required 1 Dec 2026, overdue by 11 days;
  - "documented exchange · applicability awaiting engineering confirmation";
  - affects DEL-025, and may affect ACT-105, ACT-118 and ACT-125 (no delay calculated).
  The selected priority shows Dependencies "DI-001 → DI-002 → DI-003 → MT-011 (awaiting confirmation)". The bottom chain says the links are documented but not confirmed. Next action: request confirmed information from the Mechanical design lead.
- **Design Engineer, Mechanical:** sees the same item under **Waiting on me**: Electrical design engineer, DI-002, DI-003.
- **Information Manager:** sees it as a pending information exchange.
- **Draft:** the information request goes to Demo contact 22 (Mechanical design lead), with the Electrical design engineer in cc. The body has the schedule's evidence, the deadline, DEL-025, the possibly affected activities and the escalation procedure. The drawer says "draft only, never sent" and warns about simulated contacts.

**IFC property findings:**
- The BIM Manager and BIM Modeller (Electrical) see AF-108 ("Distribution boards without a nominal current: 57 of 57"), AF-104 and AF-109. AF-108 puts ACT-125 and ACT-105 at risk.
- The modeller gets **View affected elements** and **Draft clarification request**. The manager gets **Inspect finding** and **Draft correction request**.
- The status and dates are identical in both perspectives.

**CL-042..047 coordination findings:**
- The BIM Coordinator sees six "Computed – unreviewed" findings. CL-042 and CL-043 block ACT-105; the rest put it at risk.
- **Model context** loads the viewer only on that tab and highlights CL-042's 2 confirmed elements (exactly the `/intel/highlight` set, checked in the live test). It then flies to them.
- **Inspect finding** opens Models & Documents with `show=issue:CL-042`.
- The modeller's MT-012 ("Investigate computed clash CL-042") appears in its own list.

**Shared items:** DEL-025 appears for the PM, BIM Manager, Information Manager and Document Controller, each with its own reason and action. All four show "Submitted", due 8 Dec, tier 1, responsible Electrical BIM lead.

## 7. Dynamic tests (isolated test projects)

All of these are in `tests/workspace.test.mjs`. Output: `docs/phase3-evidence/unit-workspace.txt`.

| # | Scenario | Result |
|---|---|---|
| 8 | **Responsibility change** through a new version of the contact directory | Before validation, DI-001's responsible contact is still Demo contact 22. After an authorised acceptance it is Demo contact 30. |
| 8 | **Deadline change** through a new version of the interface matrix | The Electrical "waiting for" date stays 2026-12-01 until the version is accepted, then becomes 2026-11-24. |
| 8 | **New validated dependency** (ACT-116 → DI-001) | Before confirmation, ACT-116's workspace item is unchanged. After an engineer confirms it (Mandatory), DI-001 lists ACT-116 with gate Mandatory, its reasons mention ACT-116, and ACT-116 is no longer PASSES. |
| 8 | Proposed changes are visible | The Information Manager gets a "governance review" item for the version changes. |
| 2 | **Finding resolution** | A coordination finding set to "Verified closed" leaves every workspace. |
| 2 | **Deadline and period** | Moving a date re-ranks the item (due in period → overdue). A shorter period moves a date out of "due in the period". |
| 6, live | **Role and discipline switching** | All 7 perspectives read the same items. Electrical and Mechanical see opposite sides of DI-001. Switching the role clears the previous role's "acting as" and discipline (checked in the browser, not in an automated test). |
| 9 | **Missing information** | With a directory that has no Mechanical design lead, the item keeps the role and shows no person, and the draft says "not established". |
| 3, 5 | Missing responsibility, empty project | An unowned input is attributed to nobody. An empty project gives zero KPIs and an explained empty waiting view. |
| 12 | **Project independence** | Northgate (Fire engineer, Fire protection supervisor, …) gets seven workspaces with its own role names and disciplines, and no Riverside id, person or file. Each project sees nothing of the other. |
| 11 | **Permissions** | See section 8. |
| 13 | Riverside · VTT | All seven perspectives read without writing anything (the knowledge summary is identical before and after). The baseline is 25/13/6/4/2, with 12 activities needing intervention. A 2-week period is recalculated by the server. |

## 8. Permission audit

**The role selector is not authorisation.** What the server enforces:

| Check | Enforcement | Test |
|---|---|---|
| Contact details (names in context, e-mail addresses) | Shown only when the server's configuration check passes (local administrator). The `x-pi-role` header and `role=` parameter are ignored. | 11: a remote request claiming `administrator` gets no address, for all 7 roles plus `administrator` |
| Edit rights (`canEdit`) | From the same check, never from the role | 11: `canEdit` is false for every role remotely |
| Unknown role | Falls back to the Project Manager perspective; no new perspective is created | 11 |
| The facts behind items | The same work items for local and remote users; only contacts and validation rights differ | 11 |
| Writes | The workspace endpoints are GET only. Validation, decisions and drafts stay on the existing routes and their checks (Phase 2.3.1 tests). There is no send route. | 10: `…/send` paths are refused |
| Restricted documents | Unchanged (Phase 2.3.1): hidden by the knowledge service the workspace reads through | existing |

**Outstanding:**
- **The signed-in Autodesk permission audit was not done.** This server runs with `APS_AUTH_MODE=app` (the app's two-legged token), so per-user ACC folder permissions can't be exercised. The audit still needed: sign in as two ACC users with different folder rights, then confirm that each user's workspace lists only the ACC documents they can open ("Open source document" and the Evidence card use the inventory read with that user's token).
- Mapping project roles to signed-in people (who is "the Electrical design lead") is still a choice made in the UI ("acting as"), not an identity binding.

## 9. UI and model interaction

**Layout:**
- **Header:** role, discipline, acting as, contacts (marked simulated), the shared assessment toolbar, ACC status and last sync, and a "Demonstration data" chip with the disclosure in its tooltip.
- **Body:** 5 KPIs → list and selected priority → tabs (Evidence | Dependencies | Affected activities | Model context) → information dependency chain.
- **Resolutions:** 1440×900 and 1920×1080 (screenshots 01–07). Below 1300 px the list and detail stack.
- **Design language:** the existing components, colours and pills. Colour carries meaning (red blocked/overdue, amber at risk); zero is never coloured.

**Navigation with filters:**
- Investigate activity → Project Intelligence › Activity investigation (`activity=`).
- Investigate dependency → Project Knowledge › Dependencies (`node=`).
- Open validation queue → Project Knowledge › Queue.
- Inspect finding → Models & Documents (`show=issue:` / `auditFinding:`).
- Information gap → Models & Documents › Equipment (`eq=`).
- ACC document → the ACC web view (new tab).

**Model:**
- The viewer is created only when the Model context tab opens. It reuses the shared federated viewer, so no model is downloaded again (the existing reuse test still passes).
- Only confirmed elements are highlighted, from `highlightFor` or from the record's own GlobalIds. With 20 elements or fewer, it flies to them.
- If fewer elements have geometry than were confirmed, the banner says "n of m".
- Isolate, Fly to, Reset view, and Open in Models & Documents are provided.

**Drafts:** the existing editor, with eight types:
- information, review_reminder, coordination, correction, clarification, resubmission, recovery, escalation.
- Each type has its own recipient rule: escalation goes to the documented escalation route, or "Escalation route not established". Each has its own lead line.
- Nothing is sent: the only action is "Copy draft".

## 10. Tests

| Suite | Result | Evidence |
|---|---|---|
| `tests/workspace.test.mjs` (new): projection, priority, responsibility, incoming/outgoing, cross-role consistency, evidence, isolation, role/discipline/period filtering, missing contacts, unconfirmed relationships, version changes, permissions, drafts, empty states, baseline | 13 / 13 | `phase3-evidence/unit-workspace.txt` |
| Project Intelligence unit tests | 125 / 125 | none |
| Repository unit tests (`npm run test:unit`) | 3338 / 3339. The existing I-595 `roadStructureData` failure is unchanged. | `unit-repository-summary.txt` |
| Mocked e2e (`projectIntelligence.spec.ts`; navigation lists updated for My Workspace) | 16 / 16 | `e2e-mocked.txt` |
| Live e2e (`workspace.live.spec.ts`, new Phase 3 test: all 7 roles in the browser, list/KPI/detail match the API, KPI filter, waiting view, draft, exact model highlight, navigation, baseline) | 14 / 14 | `e2e-live.txt` |
| Lint (`src`, `server`, `tests`) | 0 problems | `lint.txt` |
| Build (`npm run build`) | passes, 29 s | `build.txt` |
| Agnosticism audit | 30 / 4 / 3 / 5 / 0, unchanged | `agnosticism-audit.json` |

## 11. Limitations

- **Personas come from role-name patterns.** The default patterns are generic but English. A project with other conventions sets `workspace.personas`, which is a setting only (no UI yet). "Acting as" is a UI choice, not an identity binding (see section 8).
- **Waiting views use only documented exchanges and direct (depth-1) dependants.** Deeper chains appear in the Dependencies tab, not as waiting entries. "Waiting on me" lists receivers and dependent records together.
- **DI-001's evidence text** comes from the Phase 2.2 register: "0 of 71 devices". The Phase 2.5.2 generic re-verification counts 70. The workspace shows the register's text and does not reconcile the two.
- **Computed requirement findings (VF-…)** are not stored records, so they can't be drafted from. Their action opens Requirement Intelligence.
- **The coordination draft** goes to the finding's documented owner (the BIM coordinator), not to the two discipline leads. Those are not documented as recipients.
- **Model framing:** `fitHighlight` frames the highlighted level. Only sets of 20 elements or fewer are flown to.
- **No work-item state of its own.** Nothing can be marked done or snoozed in the workspace: progress comes from the registers, ACC and validations.
- **Contacts are simulated** (Demo contact NN, `*.example`), and the UI says so.
- Live mode was not exercised (the scenario date was used throughout).
- **Pre-existing issues, not changed:** lint of the `.ts` e2e files needs a root `tsconfig.json`; `/favicon.ico` returns 404; the I-595 unit test failure.
- **Signed-in Autodesk audit:** outstanding (section 8). Not deployed to EC2.

## 12. Five-minute demo walkthrough

1. **(0:00) Project Manager.** Open My Workspace and point to the header: role, the 10 project roles it acts for (simulated contacts), the assessment of 12 Dec plus 6 weeks, ACC, and the demonstration-data chip. The KPIs show 12 of 25 activities needing intervention: 4 blocked, 6 at risk, 2 insufficient evidence. Click **Blocked activities**: the list shows exactly those 4.
2. **(0:45)** Select DEL-025. It is tier 1 because it **blocks ACT-125, ACT-105 and ACT-118**, all Mandatory, and is overdue by 4 days. Show the responsible party with its documented basis, the evidence row (02_MIDP.csv row 23, governance P01 table 1 row 6), and the chain DI-001 → DI-002 → DI-003 → DEL-025 marked *awaiting confirmation*. Click **Draft escalation**: the recipient comes from the documented route, and the draft is never sent.
3. **(1:45)** Click **View root blocker**: Activity Investigation opens on the activity, with the same blockers.
4. **(2:15) Design Engineer, Electrical.** Open **Waiting for others** and select DI-001: from the Mechanical design lead, required 1 Dec, overdue 11 days, applicability awaiting confirmation. Open **Draft information request**. Then switch the discipline to **Mechanical** and open **Waiting on me**: the same item, seen by the provider.
5. **(3:15) BIM Coordinator.** CL-042 "Computed – unreviewed" blocks ACT-105. Open **Model context**: the viewer loads here only, highlights the 2 confirmed elements and flies to them. Click **Inspect finding**: Models & Documents opens with CL-042 shown.
6. **(4:00) BIM Modeller, Electrical.** AF-108 (nominal current missing on 57 of 57 boards) puts ACT-125 and ACT-105 at risk. MT-011 is due in 2 days.
7. **(4:20) Information Manager.** Five governance items, for example "AI-suggested relationships awaiting review: 14". **Open validation queue**: nothing is confirmed automatically.
8. **(4:45) Close.** Set the period to **Next 2 weeks**: the server recalculates. Every role saw the same facts, each from its own perspective.

## 13. Deliverables

- **Code**, in `cesium-poc/projects/project-intelligence/`:
  - `server/workspace/projection.mjs` (new) and `src/views/workspace.js` (new);
  - changes to `server/intelligence.mjs`, `server/knowledge/{routes,service}.mjs`, `server/equipment/routes.mjs`, `src/model/roles.js`, `src/piDemo.js`, `src/views/knowledge.js` and `src/views/views.css`.
- **Tests:**
  - `tests/workspace.test.mjs` (new);
  - updates to `tests/roles.test.mjs`, `e2e/projectIntelligence.spec.ts` (navigation list) and `e2e/workspace.live.spec.ts` (Phase 3 test).
- **Tool:** `cesium-poc/tools/pi-phase3-screenshots.mjs`.
- **Docs:**
  - this report;
  - the README Phase 3 section;
  - `docs/phase3-evidence/` (role responses, cross-role summary, queue counts, test logs, audit);
  - `docs/phase3-screenshots/`: all 7 roles at 1440 and 1920, waiting views, dependencies, drafts, KPI filter, investigation and model interaction, governance, empty state, I-595 and Seagirt.
- **ZIP:** `~/Downloads/Project_Intelligence_Phase3_Deliverables.zip`.
