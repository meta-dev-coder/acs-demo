# Onboarding a real BIM project in SuperDNA Project Intelligence

This guide is for project administrators. It applies to any ACC project; no VTT or Riverside data is needed.

## Before you start

**Access**
- **Autodesk.** An APS integration that can read the ACC project. Either:
  - the hub administrator adds the APS client id under Account Admin › Custom Integrations; or
  - users sign in with their own Autodesk account (`APS_AUTH_MODE` not set to `app`).
- **Administrator rights in Project Intelligence.** A local session on the server, or `PI_ADMIN_KEY` entered in
  Settings. Without them you can look at a project but not change it.

**Minimum files** (a project is usable with only these)
- **At least one IFC model** (`.ifc`, IFC2X3 / IFC4 / IFC4X3) in ACC. This gives model viewing, element properties,
  the model inventory and, with two or more models, the alignment assessment.

**Recommended files**

| For | Files |
|---|---|
| Construction look-ahead | The **construction programme** as a CSV or Excel export (Primavera P6, MS Project or similar) |
| Readiness | **Activity prerequisite links**: which deliverable, review, procurement item, design input or predecessor each activity needs, with a Mandatory / Advisory gate. A CSV or Excel register in your own columns. |
| What is delivered | **MIDP / TIDP or deliverables register** (CSV / Excel) |
| Responsibilities and contacts | **Governance tables** (CSV, Excel or DOCX): contact directory (name, role, team, e-mail), RACI matrix, interface matrix (provider / receiver / record / date), escalation or communication matrix, organisation chart (role, reports to) |
| Reference | **BIM execution plan, EIR, specifications** (PDF / DOCX). They are discovered and parsed; prose is read by AI only when AI extraction is switched on. |
| Other registers | Review, issue, procurement, design input, model audit and modelling task registers (CSV / Excel, mapped like the programme) |

**Supported formats**

| Format | Notes |
|---|---|
| IFC | Converted in the server |
| PDF, DOCX, TXT, MD | Read |
| CSV, XLSX | Read and mapped |
| Native authoring files (`.rvt`, `.dwg`, `.nwd` …), `.ifczip`, XER, MPP, legacy `.doc` / `.xls`, images, BCF | Listed with their limitation, not processed |

## Steps

Open **Administration › Settings › New project (guided setup)**, or **Administration › Project setup** for an existing
project.

1. **Project.** Enter:
   - the name, and optionally the type and description;
   - the time zone;
   - the assessment date: today (live), or a fixed date for a review;
   - the default look-ahead.
2. **ACC.**
   1. Choose an authorised hub and ACC project. Each Project Intelligence project has its own connection.
   2. Optionally tick folders to limit what is read. With none ticked, all of "Project Files" is read.
   3. Choose **Connect and read files**. Permission errors are shown as returned by Autodesk.
3. **Files.**
   1. Check the suggested category of each file.
   2. Change any that are wrong, then **Save classification**.
   3. Files that cannot be processed are listed with the reason.
4. **Models.**
   1. Tick the IFC files to use.
   2. For each one, set a display name, discipline (or type your own) and a short code, and mark one reference model.
      The reference model's storeys name the levels.
   3. Any number of models is allowed, including several per discipline.
5. **Process.**
   1. Choose **Process all**. Large models take minutes; the status updates on its own.
   2. Retry any that fail.
   3. Read the **alignment assessment**. If models do not share a frame, it says so. **Nothing is moved automatically**:
      ask the authors to export in shared coordinates.
6. **Schedules.** For each register (programme, delivery plan, activity links, …):
   1. Choose the file from ACC, or upload one, and choose **Read columns**.
   2. Check the suggested mapping. Map required fields to a column, or give a fixed value for every row (for example,
      Discipline = Mechanical when the export has no discipline column).
   3. Choose the date format, then **Preview**. Fix row errors at the source or in the mapping.
   4. Choose **Import**. Save the mapping as a template so the next export imports with one click.
   5. Original activity ids (A1010 …) are kept. Columns you do not map are kept with each record.
7. **Knowledge.**
   1. Choose **Read governance documents**.
   2. Check what was recognised. Structures not supported yet (RASCI matrices, information-exchange tables, equipment
      schedules) are named.
   3. Review AI suggestions, conflicts and missing contacts in **Project Knowledge › Validation Queue**. Nothing is
      confirmed without a person.
8. **Summary.**
   1. Check what the project supports now.
   2. Choose **Open the project**. It can be opened at any stage.

## Manual validation you must do

- **Model alignment.** Confirm that the models really share coordinates, even where the checks pass.
- **Activity → model mappings** (Data & Mapping › Model mapping). Proposals are suggestions; confirm them, or map by
  storey, class or elements.
- **Deliverable → ACC file mappings.**
- **Knowledge.** In the Validation Queue, confirm, reject or correct:
  - AI suggestions;
  - unverified engineering dependencies;
  - group memberships;
  - location aliases.
- **Readiness rules.** Check gates, passing states and recovery buffer in Settings › Readiness configuration.

## Not supported yet

Phase 2.5 and later:
- **Requirements.** Automatic extraction of requirements from specifications, and automatic model validation against
  them. No dataset-specific checks run on your project.
- **Equipment schedules.** Structured extraction (tags, ratings, units, matching to IFC equipment).
- **Clash tests.** Configurable clash tests run in the application.
- **Governance tables.** RASCI matrices and information-exchange tables.
- **Native schedule formats.** XER and MPP files.
- **Models.** Georeferenced placement beyond local coordinates, and a calibration UI.
- **Permissions.** Per-user ACC permission enforcement. With an app integration, every Project Intelligence user sees
  what the integration can read; keep such deployments to demonstration or trusted users.

## What you get

| With | You get |
|---|---|
| IFC models | Federated viewer, element properties, model inventory, alignment assessment |
| + specifications and governance documents | Document inventory with source evidence; people, roles, reporting and escalation where the tables are recognised |
| + programme, prerequisite links and the registers they point to | Construction look-ahead, readiness (passes / at risk / blocked / insufficient evidence), activity investigation with blockers, risks and recommended actions |
| + governance tables with responsibilities | Responsibility and contact resolution, information-dependency analysis, draft information requests (never sent) |

Every screen shows only what the available information supports. Readiness is never produced without a programme and
prerequisite evidence, and responsibilities are never invented.
