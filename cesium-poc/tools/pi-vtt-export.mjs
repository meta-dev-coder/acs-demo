/**
 * `node --max-old-space-size=8000 tools/pi-vtt-export.mjs [--zip <path>]`
 *
 * Phase 2.2 deliverables: writes Project_Intelligence_VTT_Reconciled_Registers/ under .data/project-intelligence/vtt/export
 * (registers, engineering inventory, reports, README) and, with --zip, the ZIP. Readiness figures in the comparison are
 * computed by the same engine the application uses.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { REGISTERS } from '../projects/project-intelligence/src/model/schema.js';
import { assessReadiness } from '../projects/project-intelligence/src/model/readiness.js';
import { normaliseRules } from '../projects/project-intelligence/src/model/rules.js';
import { PROVENANCE_INFO } from '../projects/project-intelligence/src/model/provenance.js';
import { SAMPLE_ROWS } from '../projects/project-intelligence/scenario/riverside.mjs';
import { proposeMappings } from '../projects/project-intelligence/server/modelMapping.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const NAME = 'Project_Intelligence_VTT_Reconciled_Registers';
const OUT = join(root, '.data/project-intelligence/vtt/export', NAME);
const E = JSON.parse(readFileSync(join(root, '.data/project-intelligence/vtt/engineering.json'), 'utf8'));
const data = JSON.parse(readFileSync(join(root, 'projects/project-intelligence/scenario/vtt/reconciled.json'), 'utf8'));
rmSync(OUT, { recursive: true, force: true });
for (const d of ['registers/xlsx', 'registers/csv', 'engineering-inventory', 'reports']) mkdirSync(join(OUT, d), { recursive: true });

const cell = v => { const s = v === null || v === undefined ? '' : Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (file, rows, cols = Object.keys(rows[0] ?? {})) => writeFileSync(join(OUT, file), `﻿${[cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n')}\n`);
async function xlsx(file, sheets) {
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of sheets) {
    const ws = wb.addWorksheet(name.slice(0, 31));
    const cols = Object.keys(rows[0] ?? {});
    ws.columns = cols.map(c => ({ header: c, key: c, width: Math.min(60, Math.max(12, c.length + 4)) }));
    ws.getRow(1).font = { bold: true };
    for (const r of rows) ws.addRow(Object.fromEntries(cols.map(c => [c, Array.isArray(r[c]) ? r[c].join('; ') : r[c] !== null && typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c]])));
  }
  await wb.xlsx.writeFile(join(OUT, file));
}

// ---------------------------------------------------------------- registers
const regDir = join(root, 'projects/project-intelligence/registers/vtt-reconciled');
for (const f of readdirSync(regDir).filter(f => f.endsWith('.xlsx'))) cpSync(join(regDir, f), join(OUT, 'registers/xlsx', f));
for (const f of readdirSync(join(regDir, 'csv'))) cpSync(join(regDir, 'csv', f), join(OUT, 'registers/csv', f));

// ---------------------------------------------------------------- engineering inventory
csv('engineering-inventory/sources.csv', E.sources.map(s => ({ ...s, limitations: s.limitations?.join(' ') })),
  ['fileName', 'accItemId', 'accVersionId', 'accVersion', 'discipline', 'documentType', 'folder', 'information', 'levels', 'extraction', 'limitations', 'sha256']);
csv('engineering-inventory/building-storeys.csv', Object.values(E.correspondence.models).flatMap(m => m.storeys),
  ['model', 'name', 'globalId', 'elevation', 'elements', 'canonical', 'basis', 'medianElementBottom', 'geometryCheck']);
csv('engineering-inventory/components.csv', E.components.map(c => ({ ...c, technical: c.technical, dimensions: c.dimensions, systems: c.systems, position: c.position, bbox: undefined })),
  ['globalId', 'model', 'versionNumber', 'versionId', 'ifcClass', 'predefinedType', 'name', 'tag', 'description', 'deviceCode', 'commonName', 'componentCode', 'systems', 'systemCodes', 'storeyNative', 'storey', 'technical', 'dimensions', 'position']);
csv('engineering-inventory/component-summary.csv', E.componentSummary);
const hv = E.schedules.find(s => s.role === 'device-schedule');
csv('engineering-inventory/equipment-schedule.csv', hv.devices.flatMap(d => (d.parameters.length ? d.parameters : [{}]).map(p => ({ deviceId: d.deviceId, name: d.name, systemName: d.systemName, location: d.location,
  serviceArea: d.serviceArea, model: d.model, page: d.page, parameter: p.label ?? '', kind: p.kind ?? '', value: p.value ?? '', unit: p.unit ?? '', parameterPage: p.page ?? '' }))));
csv('engineering-inventory/network-components.csv', E.schedules.filter(s => s.role === 'component-list').flatMap(s => s.devices.map(d => ({ document: s.fileName, deviceId: d.deviceId, name: d.name,
  productType: d.productType, model: d.model, manufacturer: d.manufacturer, page: d.page }))));
csv('engineering-inventory/schedule-ifc-matches.csv', E.scheduleMatches.map(m => ({ deviceId: m.deviceId, status: m.status, reason: m.reason, candidateCount: m.candidateCount ?? 0,
  candidates: m.candidates.map(c => `${c.ifcClass} ${c.deviceCode ?? ''} ${c.globalId}`) })));
csv('engineering-inventory/bim-requirements.csv', E.requirements.map(r => ({ ...r, levels: r.levels?.map(l => `${l.name} +${l.elevation}`), names: r.names?.map(n => n.name) })),
  ['id', 'title', 'sourceDocument', 'accItemId', 'accVersion', 'page', 'sourceText', 'discipline', 'model', 'elementTypes', 'expected', 'checkable', 'note']);
csv('engineering-inventory/model-checks.csv', E.checks.map(c => ({ ...c, failingGlobalIds: c.failingGlobalIds.slice(0, 200) })),
  ['checkId', 'requirementId', 'kind', 'title', 'why', 'sourceDocument', 'page', 'model', 'modelFile', 'modelVersionNumber', 'modelVersionId', 'elementTypes', 'applicable', 'passing', 'failing', 'expected', 'actual', 'result', 'method', 'checkedAt', 'failingGlobalIds']);
csv('engineering-inventory/model-check-failing-elements.csv', E.checks.flatMap(c => c.failingGlobalIds.filter(g => /^[0-9A-Za-z_$]{22}$/.test(g)).map(g => ({ checkId: c.checkId, model: c.model, modelVersionNumber: c.modelVersionNumber, globalId: g }))));
const selectedKeys = new Set(E.clashes.selected.map(s => `${s.rule}:${s.a.globalId}:${s.b.globalId}`));
const registered = new Map(data.registers.issues.map(i => [i.sourceIssueId, i.id]));
csv('engineering-inventory/coordination-findings.csv', E.clashes.results.map(r => ({ rule: r.rule, category: r.category, storey: r.storey, aModel: r.a.code, aVersion: r.a.versionNumber, aGlobalId: r.a.globalId, aClass: r.a.ifcClass, aName: r.a.name,
  bModel: r.b.code, bVersion: r.b.versionNumber, bGlobalId: r.b.globalId, bClass: r.b.ifcClass, bName: r.b.name, bSystems: r.b.systems, x: r.point[0], y: r.point[1], z: r.point[2],
  method: r.evidence.method, intersectingTrianglePairs: r.evidence.intersectingTrianglePairs ?? '', minDistance: r.evidence.minDistance ?? '', overlapExtent: r.evidence.overlapExtent ?? '', openingStatus: r.evidence.openingStatus ?? '',
  review: 'Computed – unreviewed', selectedForDemo: selectedKeys.has(`${r.rule}:${r.a.globalId}:${r.b.globalId}`) ? 'yes' : '', registerIssue: registered.get(`${r.rule}:${r.a.globalId}:${r.b.globalId}`) ?? '' })));
csv('engineering-inventory/coordination-summary.csv', E.clashes.rules);

// ---------------------------------------------------------------- reports
csv('reports/reconciliation-report.csv', data.report);
await xlsx('reports/reconciliation-report.xlsx', [['Reconciliation report', data.report]]);

const rules = normaliseRules({ id: 'baseline', lookaheadDays: 42, recoveryMarginDays: 1 });
const recordsOf = rows => REGISTERS.flatMap(r => (rows[r.id] ?? []).map(x => ({ ...x, kind: r.kind, _meta: { provenance: x.recordProvenance ?? 'SYNTHETIC_DEMO' } })));
const assess = rows => assessReadiness(recordsOf(rows), { assessmentDate: '2026-12-12', rules });
const orig = assess(SAMPLE_ROWS), rec = assess(data.registers);
const idx = Object.fromEntries(Object.values(E.models).map(m => [m.code, { ...JSON.parse(readFileSync(join(root, '.data/project-intelligence/models', m.key, 'index.json'), 'utf8')), code: m.code }]));
const proposals = rows => rows.schedule.filter(a => proposeMappings({ id: a.id, name: a.name, discipline: a.discipline, storey: a.storey }, idx).proposals.length).length;
const a105 = r => r.activities.find(a => a.activityId === 'ACT-105');
const comp = [
  ['Activities', SAMPLE_ROWS.schedule.length, data.registers.schedule.length],
  ['Expected deliverables', SAMPLE_ROWS.midp.length, data.registers.midp.length],
  ['Deliverables linked to actual ACC files', 0, data.fileMappings.length],
  ['Activities with a model mapping proposal (needs confirmation)', proposals(SAMPLE_ROWS), proposals(data.registers)],
  ['Verified (user-confirmed) model mappings', 0, 0],
  ['Model audit findings from actual checks', 0, data.registers.modelAudit.length],
  ['Coordination findings from the actual models (in register)', 0, data.registers.issues.length],
  ['Computed coordination findings (all, unreviewed)', 0, E.clashes.results.filter(r => ['verified_intersection', 'structural_intersection'].includes(r.category)).length],
  ['Records simulated (whole record)', Object.values(SAMPLE_ROWS).flat().length, Object.values(data.registers).flat().filter(r => r.recordProvenance === 'SIMULATED_WORKFLOW').length],
  ['Records grounded in actual sources (VTT, ACC, computed)', 0, Object.values(data.registers).flat().filter(r => r.recordProvenance !== 'SIMULATED_WORKFLOW').length],
  ['Readiness: passing', orig.summary.PASSES, rec.summary.PASSES], ['Readiness: at risk', orig.summary.AT_RISK, rec.summary.AT_RISK],
  ['Readiness: blocked', orig.summary.BLOCKED, rec.summary.BLOCKED], ['Readiness: insufficient evidence', orig.summary.INSUFFICIENT_EVIDENCE, rec.summary.INSUFFICIENT_EVIDENCE],
  ['ACT-105 direct blockers', a105(orig).directBlockerCount, a105(rec).directBlockerCount], ['ACT-105 risks', a105(orig).riskCount, a105(rec).riskCount],
].map(([measure, original, reconciledValue]) => ({ measure, originalRiverside: original, vttReconciled: reconciledValue }));
csv('reports/comparison-report.csv', comp);
const status = r => r.activities.map(a => `| ${a.activityId} | ${a.name} | ${a.status.replace('_', ' ').toLowerCase()} | ${a.directBlockerCount} | ${a.riskCount} | ${a.unknownCount} |`).join('\n');
writeFileSync(join(OUT, 'reports/comparison-report.md'), `# Original Riverside vs VTT-reconciled\n\nAssessment date 2026-12-12, six-week window, recovery buffer 1 day (the same rules for both). Figures computed by the Project Intelligence readiness engine.\n\n| Measure | Original Riverside | VTT-reconciled |\n|---|---|---|\n${comp.map(c => `| ${c.measure} | ${c.originalRiverside} | ${c.vttReconciled} |`).join('\n')}\n\nACT-105 blockers (reconciled): ${a105(rec).prerequisites.filter(p => p.classification === 'blocker').map(p => p.refId).join(', ')}. Upstream cause: DEL-025 ← DI-003 ← DI-002 ← DI-001 (the actual HVAC device schedule states no electrical input power).\n\n## Reconciled activities\n\n| Activity | Name | Status | Blockers | Risks | Unknown |\n|---|---|---|---|---|---|\n${status(rec)}\n`);

const s = data.summary;
const byReg = data.report.reduce((a, r) => { (a[r.register] ??= {}); a[r.register][r.classification] = (a[r.register][r.classification] ?? 0) + 1; return a; }, {});
const AUDIT = {
  '01 Construction Schedule': ['All 24 activities (dates, durations, owners, logic).', 'Storeys now use the actual IFC storey names (Level_01…Level_05, Basement); each activity states its actual model coverage (element counts per model and storey); ACT-116 corrected from "Roof plant" to the Level_05 technical room where the device schedule and IFC put the air handling units; ACT-125 added for the basement main switchboard PKE01.', 'Dates, durations, owners and sequencing.', 'The VTT dataset has no construction programme.', 'Sprinkler activities (ACT-107/114/117) and finishes (ACT-112/122) have no model coverage: no sprinkler model exists; finishes are not modelled.'],
  '02 MIDP': ['All 28 deliverables.', `${s.deliverablesLinkedToAcc} deliverables now reference the exact ACC file (item id, version); the electrical and HVAC model deliverables are whole-building files (DEL-033 and DEL-042 merged); 10 ACC documents added; DEL-071/072 linked to their actual files.`, 'Due dates, site need dates, acceptance states of 2D drawings.', 'There are no 2D drawings in the VTT dataset and ACC approval data is not accessible.', 'Acceptance of the ACC documents is Unknown (no approval information) — confirm in ACC.'],
  '03 Document Review Register': ['All 17 reviews.', 'None replaced: ACC reviews are not accessible to the app token.', 'Every approval (marked Approval source: Simulated).', 'The capability audit was refused for Docs reviews with app access; a user-session audit is pending.', 'Re-run the capability audit signed in as a project member.'],
  '04 Coordination Issue Register': ['CL-042…CL-045 synthetic clashes without element references.', `Replaced by ${s.coordination.inRegister} computed findings between actual IFC elements (exact triangle intersection), each with both GlobalIds, model versions, clash point and method.`, 'Severity, owner, target dates and the review decision.', 'No person has reviewed the computed findings; no external clash export is available.', 'Review each finding; a structural intersection needs the structural engineer to confirm whether an opening is provided (opening geometry is not in the extraction).'],
  '05 Procurement Register': ['All 6 items were generic.', 'Items now reference actual equipment: the four Level_02 RKE01 boards (GlobalIds, 400 V 3-phase), Level_02 cable trays (lengths summed from the model), the four AHUs matched to the device schedule, basement PKE01/UPS, Level_05 windows.', 'PO numbers, suppliers, order and delivery dates, status.', 'Not in the VTT dataset.', 'PO-105 (sprinkler pipe) is unverified: no sprinkler design exists.'],
  '06 Design Input Register': ['All 5 inputs.', 'DI-001 corrected from Missing to Incomplete: the HVAC device schedule exists (207 devices) but states no electrical input power for any device; DI-003 evidenced by the model (57 of 57 boards have nominal current 0).', 'DI-002, DI-004, DI-005 workflow and approvals.', 'Load calculations and lighting approvals are not in the dataset.', 'The DI-001 → DI-002 → DI-003 dependency is inferred from engineering practice; a domain expert should confirm it.'],
  '07 Model Audit Register': ['All 4 findings.', `Replaced by ${data.registers.modelAudit.length} findings from actual checks of the VTT specifications (storeys, origin, IsExternal, STRUC naming) and labelled data-quality observations; AF-003 and AF-005 were contradicted by the models; AF-007 cannot be checked.`, 'Status, correction dates, owners.', 'Workflow information.', `${s.checksManual} specification requirements need manual review (classification, surface materials, system property sets, assembly type references).`],
  '08 Modelling Task Register': ['All 5 tasks.', 'Re-tied to actual findings and elements (board ratings, CL-042, storey naming, STRUC storeys, placeholder device codes, insulation thickness).', 'Status, assignees, due dates.', 'Workflow information.', 'No model correction is claimed.'],
  '09 Activity Prerequisite Mapping': ['All 46 links.', `Rebuilt over the reconciled records (${data.registers.prerequisites.length} links); unreviewed or unverifiable findings are Advisory.`, 'Gates and conditions.', 'Release conditions are project decisions.', `Activity ↔ model element mappings are proposals for ${proposals(data.registers)} activities and need confirmation (Data & Mapping › Model mapping).`],
};
writeFileSync(join(OUT, 'reports/data-audit-report.md'), `# VTT data audit — Riverside registers\n\nSources inspected: ${s.sourcesInspected} ACC files (${s.documentsParsed} parsed: 9 PDFs, 1 workbook, 4 IFC models; native Revit and the Tekla archive are not readable). IFC elements read: ${s.ifcElements.toLocaleString()}. Requirements extracted from the four VTT BIM specifications: ${s.requirements}. Checks: ${s.checks} (${s.checksFailing} fail, ${s.checksManual} manual review). Coordination candidates: ${s.coordination.candidates.toLocaleString()}; verified MEP intersections ${s.coordination.verified}; structural intersections ${s.coordination.structural}; clearance cases ${s.coordination.clearance}.\n\n${Object.entries(AUDIT).map(([reg, [was, replaced, remains, why, manual]]) => `## ${reg}\n\n- **Synthetic originally:** ${was}\n- **Replaced / corrected with actual information:** ${replaced}\n- **Remains simulated:** ${remains}\n- **Why:** ${why}\n- **Needs manual confirmation:** ${manual}\n- Report rows: ${Object.entries(byReg[reg] ?? {}).map(([k, v]) => `${k} ${v}`).join(' · ')}\n`).join('\n')}`);

// ---------------------------------------------------------------- README
const provRows = Object.entries(PROVENANCE_INFO).map(([k, v]) => `| \`${k}\` | ${v.label} | ${v.description} |`).join('\n');
writeFileSync(join(OUT, 'README.md'), `# Project Intelligence — VTT-reconciled registers\n\nThe Riverside demonstration rebuilt on the actual VTT NordicLCA Office Concrete BuildingPermit dataset in ACC (project "${E.accProject.name}", inventory ${E.accProject.inventoryAt}).\n\n**Principle:** the construction project and its workflows are simulated; the building's engineering facts are not. Storeys, components, GlobalIds, ratings, document contents, ACC file identities, model checks and geometric findings come from the VTT files. Dates, owners, purchase orders, approvals, review decisions, severities and target dates are simulated and marked so.\n\nThe original Riverside registers are unchanged (regression fixture: 24 activities, 16 passing, 5 at risk, 3 blocked; ACT-105 has seven blockers).\n\n## Contents\n\n- \`registers/\` the nine registers (xlsx and csv), importable into Project Intelligence\n- \`engineering-inventory/\` sources, storeys (with cross-model correspondence), ${E.components.length.toLocaleString()} components, the HVAC device schedule (${hv.devices.length} devices, every parameter with its unit and type), network component lists, schedule ↔ IFC matches, BIM requirements, model checks (+ failing elements), all computed coordination findings\n- \`reports/\` reconciliation report (per record), data audit report (per register), comparison report (original vs reconciled, with readiness)\n\n## Provenance fields (every register)\n\n- **Record provenance** — where the record as a whole comes from.\n- **Field provenance** — \`field:SOURCE\` pairs for records that mix actual and simulated values (for example a real distribution board with a simulated purchase order).\n- **Source references** — the ACC file and version, IFC model and GlobalIds, or document page behind the record.\n\n| Code | Label | Meaning |\n|---|---|---|\n${provRows}\n\n## Register notes\n\n1. **Construction Schedule** — simulated activities on actual storeys; *Model coverage* states the actual elements (or "Not modelled").\n2. **MIDP** — *Deliverable source*: ACC document / Expected – not in ACC / Simulated requirement; ACC item id, file name and version for actual files. A file in ACC is never treated as authorised.\n3. **Document Review Register** — *Approval source*: every approval is Simulated (ACC reviews are not accessible). Revisions are engineering revisions, not ACC version numbers.\n4. **Coordination Issue Register** — computed findings between actual elements; *Evidence status* "Computed – unreviewed"; *Finding category*, *Detection method* and *Clash point* from the geometry; severity, owner and dates simulated.\n5. **Procurement Register** — actual equipment (identifier, GlobalIds, type, rating as stated, source document, storey, activity); PO fields simulated. Unmatched items are labelled unverified.\n6. **Design Input Register** — *Dependency basis*: Source document / Engineering workflow (inferred) / Domain expert confirmed / Demonstration only; *Evidence* states what the source shows.\n7. **Model Audit Register** — actual findings: requirement and source page, applicable / passing / failing counts, affected GlobalIds (sample; full list in engineering-inventory), expected vs actual, model version id.\n8. **Modelling Task Register** — tasks for actual findings, with GlobalIds and related finding / issue / requirement.\n9. **Activity Prerequisite Mapping** — rebuilt over the reconciled records; *Applicability* explains why a finding applies to an activity.\n\nGenerated by tools/pi-vtt-extract.mjs, tools/pi-vtt-reconcile.mjs and tools/pi-vtt-export.mjs. No VTT file was modified and nothing was written to ACC.\n`);

const zipArg = process.argv.indexOf('--zip');
if (zipArg > 0) {
  const target = process.argv[zipArg + 1];
  if (existsSync(target)) rmSync(target);
  execFileSync('zip', ['-qr', target, NAME], { cwd: join(OUT, '..') });
  console.log(`zip: ${target}`);
}
console.log(JSON.stringify(comp.map(c => [c.measure, c.originalRiverside, c.vttReconciled])));
