/**
 * `node --max-old-space-size=8000 tools/pi-vtt-reconcile.mjs`
 *
 * Phase 2.2: builds the VTT-reconciled demonstration dataset from .data/project-intelligence/vtt/engineering.json
 * (tools/pi-vtt-extract.mjs) and the unchanged Riverside registers, validates every row with the register schema, and
 * writes:
 *   projects/project-intelligence/scenario/vtt/reconciled.json      registers, verified file mappings, report, summary
 *   projects/project-intelligence/scenario/vtt/evidence.json        the evidence the app shows (bounded subset)
 *   projects/project-intelligence/registers/vtt-reconciled/         the nine registers (.xlsx and .csv)
 * The Riverside sample registers are not touched.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGISTERS } from '../projects/project-intelligence/src/model/schema.js';
import { toCsv, validateRegister, writeRegisterWorkbook } from '../projects/project-intelligence/server/registers.mjs';
import { buildReconciled, evidenceSnapshot } from '../projects/project-intelligence/server/vtt/reconcile.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const E = JSON.parse(readFileSync(join(root, '.data/project-intelligence/vtt/engineering.json'), 'utf8'));
const reconciled = buildReconciled(E);

// Validate exactly as an import would (references resolved across registers, enums, dates, IDs).
const ids = new Map();
for (const r of REGISTERS) ids.set(r.kind, new Set(reconciled.registers[r.id].map(x => x.id)));
let problems = 0;
for (const register of REGISTERS) {
  const rows = reconciled.registers[register.id];
  const parsed = { headers: register.columns.map(c => c.header), rows: rows.map((row, i) => ({ row: i + 2, cells: Object.fromEntries(register.columns.map(c => [c.header,
    row[c.key] === undefined || row[c.key] === null ? '' : Array.isArray(row[c.key]) ? row[c.key].join('; ') : String(row[c.key])])) })) };
  const v = validateRegister(register, parsed, { knownIds: kind => ids.get(kind) ?? new Set() });
  if (v.fileErrors.length || v.errors.length) { problems += v.errors.length + v.fileErrors.length; console.log(register.id, v.fileErrors, v.errors.slice(0, 8)); }
}
if (problems) { console.error(`${problems} validation problems; nothing written.`); process.exit(1); }

const scen = join(root, 'projects/project-intelligence/scenario/vtt');
const regs = join(root, 'projects/project-intelligence/registers/vtt-reconciled');
mkdirSync(scen, { recursive: true }); mkdirSync(join(regs, 'csv'), { recursive: true });
writeFileSync(join(scen, 'reconciled.json'), `${JSON.stringify({ generatedAt: E.generatedAt, accProject: E.accProject, ...reconciled }, null, 1)}\n`);
writeFileSync(join(scen, 'evidence.json'), JSON.stringify(evidenceSnapshot(E, reconciled)));
for (const register of REGISTERS) {
  const rows = reconciled.registers[register.id];
  writeFileSync(join(regs, `${register.file}.xlsx`), await writeRegisterWorkbook(register, rows, { provenance: 'MIXED (see Record provenance and Field provenance columns)',
    note: 'VTT-reconciled demonstration register (Phase 2.2). Engineering facts from the VTT dataset in ACC; workflow fields simulated where stated.' }));
  writeFileSync(join(regs, 'csv', `${register.file}.csv`), toCsv(register, rows));
  console.log(`${register.file}: ${rows.length} rows`);
}
console.log(JSON.stringify(reconciled.summary, null, 1));
