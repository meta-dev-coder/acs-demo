# Role-based navigation

One application and one set of screens. The selected role changes three things:
- which screens the sidebar lists;
- the order they appear in;
- how a shared screen opens (its **lens**).

**The role is a presentation choice, not an authorisation mechanism.**

The code is in:
- `src/model/navigation.js`: the menus, the admin screens, how a requested screen is resolved, and the lenses;
- `src/piDemo.js`: the sidebar, the lens strip and role switching;
- `src/views/preferences.js`: Personal settings.

## Menus

| Role | Primary | More (collapsed by default) |
|---|---|---|
| Project Manager | My Workspace, Overview, Project Intelligence, Information Delivery, Project Knowledge, Weekly Reports | BIM Coordination, Models & Documents, Requirements |
| BIM Manager | My Workspace, Overview, Project Intelligence, BIM Coordination, Requirements, Information Delivery, Models & Documents, Project Knowledge, Weekly Reports | none |
| Information Manager | My Workspace, Overview, Information Delivery, Project Knowledge, Requirements, Models & Documents, Weekly Reports | Project Intelligence, BIM Coordination |
| BIM Coordinator | My Workspace, BIM Coordination, Models & Documents, Requirements, Weekly Reports | Overview, Project Intelligence, Information Delivery, Project Knowledge |
| Document Controller | My Workspace, Information Delivery, Models & Documents | Project Knowledge, Weekly Reports |
| Design Engineer | My Workspace, Project Intelligence, BIM Coordination, Information Delivery, Models & Documents, Requirements | Overview, Project Knowledge, Weekly Reports |
| BIM Modeller | My Workspace, BIM Coordination, Models & Documents, Requirements | Project Intelligence, Information Delivery |

**Administration** (Project setup, Data & Mapping, Project settings) appears only when the server reports configuration rights (`canConfigure` from `GET /intel/projects`). The rights come from an administrator key or a local administrator session. No role implies them.

**Personal settings** appear for everyone. They hold:
- the perspective and the discipline My Workspace opens with;
- which project the browser opens;
- the sidebar preferences;
- resetting the saved assessment view;
- entering the administrator key.

**Project settings** (Administration) hold project-level configuration: project details, datasets, readiness rules and version history.

"Requirement Intelligence" is shown as **Requirements** in the sidebar. The tooltip, aria-label and page title keep the full name. The collapsed icon-only rail and its tooltips are unchanged.

## Behaviour

- **Landing screen:** My Workspace, including for an unknown or missing `section`.
- **Role change:** the sidebar is rebuilt. If the current screen is not in the new role's menus, My Workspace opens and a notice says why.
- **More group:** collapsed by default and remembered per browser. It opens by itself when the current screen is one of its entries.
- **Direct links and in-app drill-downs** to a shared screen outside the role's menus still open it, so links shared between people in different roles keep working. The sidebar shows it as a temporary italic entry. Hiding a menu is presentation only, and the server applies the same rules either way.
- **Administration URL without rights:** never shown; My Workspace opens with a notice.

**Role lenses** (`LENSES`): when a role opens a shared screen through a link that names no tab or view, the screen opens on the role's tab or view. Examples:
- Document Controller → Information Delivery › Pending review;
- BIM Manager → Requirements › Validation results;
- Information Manager → Project Knowledge › Dependencies;
- Design Engineer → Models › Equipment.

A strip above the screen states the role's focus and offers cross-screen shortcuts or shared assessment filters, for example:
- Project Manager → Blocked activities;
- Information Manager → Delivery dependencies;
- Document Controller → Documents and revisions.

The shortcuts reuse the screens' own URL parameters and filters. No data is computed and no business logic is duplicated.

## Security

- **What the server enforces:**
  - writes need configuration rights (unchanged);
  - contact details and restricted documents are withheld without rights (unchanged).
- **New in this change:** the read APIs used only by the administration screens now also need configuration rights:
  - `/intel/data`, `/intel/reconciliation`, `/intel/import-profiles`;
  - `/acc/projects`, `/acc/folders`, `/acc/capabilities`, `/onboarding/summary`.
  A direct URL or API call gets 403, whatever role or `x-pi-role` header is sent.
- **The role selector grants nothing:** tests send all seven roles plus "administrator" from a remote address and get no rights.
- **Not yet possible:** project membership and per-user document access. They need Autodesk user-level permissions, which have not been verified (the server uses app access). The existing demonstration-only restriction stays.

## Tests

| Suite | Result |
|---|---|
| `tests/navigation.test.mjs` (new, 7 tests) | 7/7 |
| Project Intelligence unit tests | 139/139 |
| Repository unit tests | 3345/3346 (the existing I-595 `roadStructureData` failure) |
| Mocked e2e (`e2e/projectIntelligence.spec.ts`) | 18/18 |
| Live e2e (`e2e/workspace.live.spec.ts`) | 14/14 |
| Lint (`src`, `server`, `tests`) | 0 problems |
| Build | passes |

`tests/navigation.test.mjs` covers:
- all seven menus and their order;
- hidden screens;
- Administration with and without rights;
- Personal settings;
- the landing screen;
- role-switch and direct-URL resolution;
- the short label;
- lenses pointing at real tabs and views;
- the server refusing the admin APIs for every role.

The mocked e2e has 3 new or updated tests:
- the seven sidebars in the browser, tooltips, More, role-switch redirect and the link-opened entry;
- administration URLs without rights;
- Personal settings without rights.

The live e2e viewer-reuse test now runs as the BIM Manager, because Models & Documents is under More for the Project Manager.

Screenshots: `docs/phase3-navigation-screenshots/` (`tools/pi-navigation-screenshots.mjs`):
- 1–7: the seven role sidebars;
- 8: collapsed rail with a full-name tooltip;
- 9: an admin URL without rights;
- 10–12: Personal settings, then Administration after the key is accepted;
- 13–15: lenses;
- 16: role-switch redirect;
- 17: a link-opened screen.

## Limitations

- **Project settings** are now administration-only. Without rights, the readiness configuration is no longer viewable read-only in the app. The `GET /intel/config` API is unchanged.
- **Lenses** set the opening tab or view, a focus line and shortcuts. They do not change a screen's columns or computations. Role-specific content in depth is in My Workspace.
- **BIM Coordination and Weekly Reports** are still "not available yet" screens (later phases).
- **The Design Engineer and BIM Modeller discipline** is not yet applied as a filter on the shared screens. The discipline names in the look-ahead facets are project-specific.
