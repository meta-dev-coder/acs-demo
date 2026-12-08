# Phase 3.1: final navigation simplification

**Status:** complete and waiting for review. Nothing is committed or deployed.

**Unchanged** (presentation and navigation only):
- readiness;
- requirement validation;
- equipment;
- knowledge graph;
- coordination status;
- role mappings;
- pending validations;
- historical evidence;
- model conversion;
- ACC.

The Phase 3.1 correction proposals were not applied.

## Summary

- **Sidebar:** 2–5 items per role. There is no "More" group, and no Administration or Personal settings in the sidebar.
- **Consolidated workspaces:** eight parent workspaces (`HUBS` in `src/model/navigation.js`) each put **one tab bar** over the existing screens:
  - Construction Readiness;
  - Information Delivery;
  - BIM Quality;
  - BIM Coordination;
  - Project Knowledge;
  - Document Management;
  - Engineering;
  - Modelling.

  A tab mounts the existing screen or work register (`src/views/hub.js`). The child's own title and tab bar are hidden, so there is one level of tabs. Two tabs of the same screen switch inside it, with no reload and no re-fetch. When a screen changes its own tab (opening an activity from the look-ahead), the hub tab follows.
- **Header:**
  - a settings menu (gear) with Project setup / Data & Mapping / Project settings, shown only with server-reported configuration rights;
  - a profile menu with Personal settings and Role preview;
  - a "Role preview ✕" badge to leave the preview;
  - an empty, flexible slot reserved for Ask the Twin (no placeholder button).
- **Reports:** hidden (Phase 5, contextual through Ask the Twin).
- **Routes:** every Phase 3.1 route still exists. Old deep links open the right parent workspace and tab, for example:
  - `?section=intelligence&tab=investigation` → Construction Readiness › Activity Investigation;
  - `?section=model-quality` → BIM Quality › Model Findings;
  - `?section=requirements&tab=rules` → BIM Quality › Rule Library.

  An old `?section=delivery` link opens the delivery screen; a sidebar click opens the role's first tab.
- **New registers** (same projection, no new engine):
  - Critical Deliverables (overdue, or blocking / putting upcoming activities at risk);
  - Model Deliverables (model deliverables and acceptance);
  - Acknowledgements (reviews and their acknowledgement state).

## Final navigation

| Role | Sidebar | Tabs |
|---|---|---|
| Project Manager | My Workspace · Project Overview · Construction Readiness · Information Delivery | Readiness: Look-ahead, Activity Investigation, Issues & Risks. Delivery: Critical Deliverables, Delivery Status, Dependencies |
| BIM Manager | My Workspace · BIM Quality · BIM Coordination · Information Delivery · Models & Documents | Quality: Model Findings, Requirements, Rule Library, Validation Results, Run History. Coordination: Coordination Findings, Issue Resolution. Delivery: **Model Deliverables** (default), Delivery Status |
| Information Manager | My Workspace · Information Delivery · Project Knowledge · Models & Documents | Delivery: MIDP / TIDP, Information Exchanges, Delivery Status. Knowledge: Documents, Organisation & Responsibilities, Dependencies, Requirements, Validation Queue |
| BIM Coordinator | My Workspace · BIM Coordination · Models & Documents | Coordination Findings, Issue Resolution, Applicable Requirements (integrated 3D kept) |
| Document Controller | My Workspace · Document Management | Document Register, Submissions & Reviews, Delivery Deadlines, Acknowledgements, Versions |
| Design Engineer | My Workspace · Engineering · BIM Coordination · Models & Documents | Engineering: Design Inputs, Design Deliverables (discipline filter kept), Equipment Intelligence, Requirements. Coordination: Coordination Findings, Issue Resolution |
| BIM Modeller | My Workspace · Modelling · Models & Documents | My Modelling Tasks, Model Corrections, Coordination Issues, Applicable Requirements (highlight, fly-to, isolate, properties kept) |

## Old → new mapping (every Phase 3.1 entry)

| Phase 3.1 entry | Now |
|---|---|
| My Workspace | unchanged (landing) |
| Project Overview / BIM Overview / Information Overview | Project Overview (PM sidebar); a contextual link in My Workspace for the BIM Manager, Information Manager, BIM Coordinator and Document Controller; old ids are aliases |
| Construction Readiness (look-ahead + investigation) | Construction Readiness › Look-ahead / Activity Investigation (PM); a contextual link in My Workspace for the other roles; "Investigate activity" record links |
| Issues & Risks | Construction Readiness › Issues & Risks |
| Information Delivery | Information Delivery hub (PM, BIM Manager, Information Manager), per role; Document Management › Delivery Deadlines; "Investigate deliverable" links |
| Design Deliverables | Engineering › Design Deliverables |
| Information Exchanges | Information Delivery › Information Exchanges (Information Manager) |
| Design Inputs | Engineering › Design Inputs |
| Submissions & Reviews | Document Management › Submissions & Reviews; Information Delivery › Delivery Status (Information Manager) |
| Document Register | Document Management › Document Register |
| Equipment Intelligence | Engineering › Equipment Intelligence; Models & Documents › Equipment |
| BIM Coordination | BIM Coordination › Coordination Findings; Modelling › Coordination Issues; a contextual link in the Information Manager's workspace |
| Issue Resolution | BIM Coordination › Issue Resolution |
| Model Quality | BIM Quality › Model Findings |
| Requirements (incl. rules, results, history) | BIM Quality tabs; "Applicable Requirements" / "Requirements" tabs in BIM Coordination, Project Knowledge, Engineering, Modelling; "Open applicable requirement" links |
| My Modelling Tasks / Model Corrections | Modelling tabs |
| Models & Documents | sidebar (BIM Manager, Information Manager, BIM Coordinator, Design Engineer, BIM Modeller); "Open in Models" links |
| Project Knowledge | sidebar (Information Manager); Information Delivery › Dependencies (PM); Document Management › Versions; "Investigate dependency", "Open in Project Knowledge", "Open validation queue" links |
| Project setup · Data & Mapping · Project settings | header settings menu (rights only) |
| Personal settings | header profile menu |
| Weekly / Coordination / Document Reports | hidden (Phase 5) |

**Nothing could not be retained.** Three capabilities have no sidebar or hub route for some roles and are reached only through contextual links:
- the PM reaches Models & Documents and Requirement Intelligence through record actions ("Open in Models", "Open applicable requirement") or a direct link;
- the BIM Coordinator and BIM Modeller reach Information Delivery through "Investigate deliverable".

This is covered by a unit test that checks every capability from each role's Phase 3.1 sidebar.

## Tests

| Suite | Result |
|---|---|
| Navigation unit tests (rewritten) | 8 / 8: menu counts and order for all seven roles; hub tabs; every Phase 3.1 entry still opens; old deep links → parent and tab; every former capability reachable; administration and role preview; disciplines |
| Project Intelligence unit tests | 141 / 141 |
| Repository unit tests | 3354 / 3355 (the existing I-595 failure) |
| Mocked e2e | 18 / 18: seven sidebars, consolidated tabs, old deep link → Activity Investigation, child-tab sync, role switching, header admin and profile menus, admin URLs without rights |
| Live e2e | 14 / 14: seven workspaces, integrated model highlight, Engineering › Equipment Intelligence, old register links → hub and tab, viewer reused across screens (through the contextual link), readiness baseline |
| Lint / build | 0 problems / passes (35 s) |
| Riverside · VTT | 25 activities: 13 pass, 6 at risk, 4 blocked, 2 insufficient evidence. Queue: 14 AI suggestions, 16 memberships, 5 aliases, 2 inferred. Both unchanged. |

**Other changes:**
- A missing guard in Requirement Intelligence: it wrote to the page after being closed, which fast tab switching exposed. Fixed.
- Equipment Intelligence keeps its own four-view switcher (Register / Gaps / Schedule vs Model / Sources) inside the Engineering tab. This is the one place with a second level.

**Screenshots** (`phase3.1-navigation-screenshots/`, `tools/pi-phase3.1-navigation-screenshots.mjs`):
- 1–7: the seven sidebars at 1440 and 1920;
- 10: BIM Quality;
- 11: Engineering;
- 12: Document Management;
- 13: Modelling with the model;
- 14: Construction Readiness › Issues & Risks;
- 15: Information Delivery (Information Manager);
- 16–18: header administration menu, profile menu, role preview;
- 19: an old deep link opening its parent and tab;
- 20: contextual links from My Workspace.
