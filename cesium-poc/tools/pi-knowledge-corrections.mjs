/**
 * `node tools/pi-knowledge-corrections.mjs [--zip <path>]`
 *
 * Phase 2.3.1: proposed corrected versions of the Riverside governance documents, made from the reconciliation against
 * the VTT-reconciled records, with a change log. The originals (the ACC copies in .data/project-intelligence/sources/
 * governance, or the identical test copies in scenario/knowledge-tests/acc-governance-p01) are only read: nothing is
 * written to ACC or to the source folders. Each proposed document is re-read with the Project Knowledge parser to check
 * that it is still recognised the same way.
 *
 * Output: .data/project-intelligence/knowledge-export/Project_Intelligence_Corrected_Governance_Pack/
 *   documents/<name>_P02-PROPOSED.<ext>, CHANGE_LOG.csv, README.md
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { parseDocument } from '../projects/project-intelligence/server/knowledge/parse.mjs';
import { interpretTable } from '../projects/project-intelligence/server/knowledge/interpret.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const ACC_COPY = join(ROOT, '.data/project-intelligence/sources/governance');
const TEST_COPY = join(ROOT, 'projects/project-intelligence/scenario/knowledge-tests/acc-governance-p01');
const SRC = existsSync(join(ACC_COPY, 'TIDP-HVAC.csv')) ? ACC_COPY : TEST_COPY;
const NAME = 'Project_Intelligence_Corrected_Governance_Pack';
const OUT = join(ROOT, '.data/project-intelligence/knowledge-export', NAME);
rmSync(OUT, { recursive: true, force: true }); mkdirSync(join(OUT, 'documents'), { recursive: true });
const sha = b => createHash('sha256').update(b).digest('hex').slice(0, 16);
const log = [];

// ---- minimal CSV row handling that keeps the file's line endings and every untouched byte
const parseRow = line => { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i += 1) { const ch = line[i]; if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
const cellOut = v => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
function editCsv(file, edits, { addColumn = null } = {}) {
  const raw = readFileSync(join(SRC, file), 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(eol);
  const header = parseRow(lines[0]);
  if (addColumn) lines[0] = `${lines[0]},${cellOut(addColumn)}`;
  for (const e of edits) {
    const i = lines.findIndex((l, n) => n > 0 && parseRow(l)[0] === e.id);
    if (i < 0) throw new Error(`${file}: no row ${e.id}`);
    const cells = parseRow(lines[i]);
    if (e.column) {
      const c = header.indexOf(e.column);
      if (c < 0) throw new Error(`${file}: no column ${e.column}`);
      log.push({ document: file, proposed: proposedName(file), row: i + 1, record: e.id, field: e.column, before: cells[c], after: e.value, reason: e.reason, source: e.source });
      cells[c] = e.value;
    }
    if (addColumn) { while (cells.length < header.length) cells.push(''); cells.push(e.note ?? ''); log.push({ document: file, proposed: proposedName(file), row: i + 1, record: e.id, field: addColumn, before: '', after: e.note, reason: e.reason, source: e.source }); }
    lines[i] = cells.map(cellOut).join(',');
  }
  if (addColumn) for (let i = 1; i < lines.length; i += 1) if (lines[i] && !edits.some(e => parseRow(lines[i])[0] === e.id)) lines[i] = `${lines[i]},`;
  return Buffer.from(lines.join(eol), 'utf8');
}
const proposedName = file => file.replace(/(_P0\d)?\.(\w+)$/, '_P02-PROPOSED.$2');

const R = 'Phase 2.2 reconciliation (VTT-reconciled records)';
const docs = {
  'TIDP-HVAC.csv': editCsv('TIDP-HVAC.csv', [
    { id: 'DEL-026', column: 'Deliverable', value: 'HVAC IFC model (whole building)', reason: 'The project record is the whole-building HVAC IFC model, not a Level 2 update.', source: `${R}: DEL-026 "HVAC IFC model (whole building), accepted for installation"` },
    { id: 'DEL-033', column: 'Acceptance status', value: 'Withdrawn (merged into DEL-026)', reason: 'DEL-033 is not a separate deliverable: its content is part of the whole-building HVAC model.', source: `${R}: DEL-033 "Merged into DEL-026"` },
    { id: 'DEL-061', column: 'Deliverable', value: 'Level_05 AHU technical room layout', reason: 'The AHUs are in the Level_05 technical room in the HVAC model; there is no roof plant.', source: `${R}: DEL-061 "Level_05 AHU technical room layout"` },
  ]),
  'TIDP-Electrical.csv': editCsv('TIDP-Electrical.csv', [
    { id: 'DEL-025', column: 'Deliverable', value: 'Electrical IFC model (whole building)', reason: 'Found in Phase 2.3.1 (hidden in the Phase 2.3 count): the project record is the whole-building electrical IFC model, not a Level 2 model.', source: `${R}: DEL-025 "Electrical IFC model (whole building), accepted for installation"` },
    { id: 'DEL-025', column: 'Acceptance status', value: 'Submitted', reason: 'Found in Phase 2.3.1: the model file is in ACC (ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc, V1, actual), so it is not "Not submitted". The record status "Submitted" is a simulated workflow status; acceptance for installation is not recorded.', source: `${R}: DEL-025 acceptance "Submitted" with its ACC file` },
    { id: 'DEL-042', column: 'Acceptance status', value: 'Withdrawn (merged into DEL-025)', reason: 'DEL-042 is not a separate deliverable: its content is part of DEL-025.', source: `${R}: DEL-042 "Merged into DEL-025"` },
  ]),
  'RIV-Responsibility-Matrix.csv': editCsv('RIV-Responsibility-Matrix.csv', [
    { id: 'CL-042; CL-043', note: 'Computed geometric intersections between actual IFC elements, review status "Computed – unreviewed": not reviewed clashes. Severity, owner and dates are simulated.', reason: 'The earlier synthetic clashes were replaced by computed findings that nobody has reviewed yet.', source: `${R}: CL-042, CL-043 "Replaced by a computed finding … review status Computed – unreviewed"` },
    { id: 'CL-044', note: 'Computed geometric intersection between actual IFC elements, review status "Computed – unreviewed": not a reviewed clash. Severity, owner and dates are simulated.', reason: 'As above.', source: `${R}: CL-044 "Replaced by a computed finding … review status Computed – unreviewed"` },
  ], { addColumn: 'Record note' }),
};

// ---- the governance DOCX: one sentence in one run
{
  const file = 'Riverside_Project_Governance_P01.docx';
  const zip = await JSZip.loadAsync(readFileSync(join(SRC, file)));
  const xml = await zip.file('word/document.xml').async('string');
  const before = 'DI-001 is marked Missing in the original register.';
  const after = 'DI-001 (the HVAC device schedule, DEL-071) exists; its electrical input ratings are incomplete.';
  if (xml.split(before).length !== 2) throw new Error('DOCX: the DI-001 sentence was not found exactly once');
  zip.file('word/document.xml', xml.replace(before, after));
  docs[file] = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  log.push({ document: file, proposed: proposedName(file), row: 'Design interface matrix › paragraph 2', record: 'DI-001', field: 'text', before, after,
    reason: 'The schedule exists (207 devices in the PDF); only the electrical input ratings are missing (power stated for 0 of 71 devices). "Missing" overstates the gap.', source: `${R}: DI-001 "Incomplete", VTT_DOCUMENT evidence` });
}

// ---- no document change proposed
const floors = ['DEL-011', 'DEL-012', 'DEL-013', 'DEL-014', 'DEL-015', 'DEL-021', 'DEL-022', 'DEL-023', 'DEL-024', 'DEL-027', 'DEL-028', 'DEL-031', 'DEL-032', 'DEL-034', 'DEL-041', 'DEL-043', 'DEL-044', 'DEL-051', 'DEL-052', 'DEL-053'];
for (const id of floors) log.push({ document: 'TIDP-*.csv', proposed: '(none)', row: '', record: id, field: 'Deliverable', before: '"Level N …"', after: '(unchanged)', reason: 'Floor naming difference ("Level N" vs IFC storey "Level_0N"). Settled by a location alias once an administrator validates it; the documents keep their naming.', source: 'Project Knowledge › Validation Queue › Location aliases' });
log.push({ document: 'Original_02_MIDP.csv', proposed: '(none)', row: '', record: 'DEL-026, DEL-033, DEL-042, DEL-061', field: '', before: '', after: '(unchanged)', reason: 'Historical reference register: kept as it was issued; it is not used for current governance.', source: 'Classification rule "Original register copies"' });

// ---- write, then check each proposed document still reads the same way
const checks = [];
for (const [file, bytes] of Object.entries(docs)) {
  writeFileSync(join(OUT, 'documents', proposedName(file)), bytes);
  const read = async b => { const p = await parseDocument(b, file); const t = p.blocks.filter(x => x.kind === 'table').map(x => interpretTable(x)); return { interpreters: t.map(x => x.interpreter?.id ?? null).join(','), facts: t.reduce((n, x) => n + x.facts.length, 0) }; };
  const [a, b] = [await read(readFileSync(join(SRC, file))), await read(bytes)];
  checks.push({ document: file, original: sha(readFileSync(join(SRC, file))), proposed: sha(bytes), interpreterBefore: a.interpreters, interpreterAfter: b.interpreters, factsBefore: a.facts, factsAfter: b.facts, sameReading: a.interpreters === b.interpreters });
}
const cell = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const cols = ['document', 'proposed', 'row', 'record', 'field', 'before', 'after', 'reason', 'source'];
writeFileSync(join(OUT, 'CHANGE_LOG.csv'), `﻿${[cols.join(','), ...log.map(r => cols.map(c => cell(r[c])).join(','))].join('\n')}\n`);
writeFileSync(join(OUT, 'README.md'), `# Riverside governance documents: proposed corrections (P02-PROPOSED)

These are **proposals for review**, made from the Phase 2.2 reconciliation of the Riverside governance documents
against the VTT-reconciled project records. They are not approved, not issued and not uploaded to ACC. The original
documents in ACC (Project Intelligence POC › 00 - Project Standards, V1) are unchanged.

| Proposed document | Changes |
|---|---|
${Object.keys(docs).map(f => `| ${proposedName(f)} | ${log.filter(l => l.document === f).map(l => `${l.record}: ${l.field}`).join('; ')} |`).join('\n')}

- **CHANGE_LOG.csv**: every change with row, field, before, after, reason and source. It also lists the items where no
  document change is proposed: the 20 floor-name differences, settled by location aliases, and the historical MIDP copy.
- **Reading check**: each proposed document was re-read by the Project Knowledge parser:
${checks.map(c => `  - ${c.document}: ${c.sameReading ? 'read the same way' : '**read differently**'} (${c.interpreterAfter}; ${c.factsBefore} → ${c.factsAfter} facts; sha256 ${c.original} → ${c.proposed}).`).join('\n')}
- **DEL-033 and DEL-042** are marked "Withdrawn (merged into …)" rather than deleted, so that the register keeps its history.
- **CL-042 to CL-044** get a "Record note" column. It says they are computed, unreviewed geometric intersections. It
  does not turn them into reviewed clashes.

To use one, review it, issue it as a new version through the project's normal document control, then sync Project
Knowledge. The change then appears as a version change for review.
`);
console.log(JSON.stringify({ source: SRC.replace(ROOT, ''), documents: Object.keys(docs).map(proposedName), changes: log.filter(l => l.proposed !== '(none)').length, noChange: log.filter(l => l.proposed === '(none)').length, checks }, null, 1));
const zip = process.argv.includes('--zip') ? process.argv[process.argv.indexOf('--zip') + 1] : null;
if (zip) { if (existsSync(zip)) rmSync(zip); execFileSync('zip', ['-qr', zip, NAME], { cwd: join(OUT, '..') }); console.log(`zip: ${zip}`); }
