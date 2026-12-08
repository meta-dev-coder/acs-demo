/**
 * `node tools/pi-registers.mjs`: writes Project Intelligence's register files.
 *
 *   projects/project-intelligence/registers/templates/<NN>_<Register>.xlsx   empty templates (columns, dropdowns, instructions)
 *   projects/project-intelligence/registers/samples/<NN>_<Register>.xlsx     the Riverside demo rows (provenance SYNTHETIC_DEMO)
 *   projects/project-intelligence/registers/samples/csv/<NN>_<Register>.csv  the same rows as CSV
 *
 * Local files only. Nothing is uploaded to ACC.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGISTERS } from '../projects/project-intelligence/src/model/schema.js';
import { SAMPLE_ROWS, SCENARIO } from '../projects/project-intelligence/scenario/riverside.mjs';
import { toCsv, writeRegisterWorkbook } from '../projects/project-intelligence/server/registers.mjs';

const root = fileURLToPath(new URL('../projects/project-intelligence/registers/', import.meta.url));
for (const dir of ['templates', 'samples', 'samples/csv']) mkdirSync(join(root, dir), { recursive: true });
for (const register of REGISTERS) {
  writeFileSync(join(root, 'templates', `${register.file}.xlsx`), await writeRegisterWorkbook(register, [], { note: 'Template. Fill one row per record; IDs must be stable across re-imports.' }));
  const rows = SAMPLE_ROWS[register.id];
  writeFileSync(join(root, 'samples', `${register.file}.xlsx`), await writeRegisterWorkbook(register, rows, { provenance: SCENARIO.provenance, note: `${SCENARIO.name} demonstration scenario. ${SCENARIO.note}` }));
  writeFileSync(join(root, 'samples', 'csv', `${register.file}.csv`), toCsv(register, rows));
  console.log(`${register.file}: ${rows.length} sample rows`);
}
