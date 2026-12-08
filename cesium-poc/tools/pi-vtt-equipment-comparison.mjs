/**
 * `node tools/pi-vtt-equipment-comparison.mjs [--out <file.json>]`
 *
 * Phase 2.5.2 VTT comparison. READ-ONLY: reads the local copy of the Granlund HVAC device schedule
 * (.data/project-intelligence/sources/, the same file the VTT adapter read from ACC) and runs
 *   1. the GENERIC table extraction with no configuration (does it recognise the document?);
 *   2. the GENERIC record extraction with a declarative layout PROFILE (configuration, not code: bounded patterns,
 *      validated by the same safe-pattern check as rules) and a Finnish field → property MAPPING (configuration);
 *   3. the existing VTT Granlund parser (server/vtt/documents.mjs parseDeviceSchedule), unchanged;
 * and compares devices, identifiers, electrical input power, voltage and other properties. Nothing is written to any
 * project, nothing is sent to an AI provider, the VTT adapter is not modified.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractTables } from '../projects/project-intelligence/server/equipment/extract.mjs';
import { buildRecords } from '../projects/project-intelligence/server/equipment/records.mjs';
import { pdfPages, parseDeviceSchedule, ratingKind } from '../projects/project-intelligence/server/vtt/documents.mjs';
import { proposeMatches } from '../projects/project-intelligence/server/equipment/match.mjs';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const FILE = fileURLToPath(new URL('../.data/project-intelligence/sources/Office_concrete_HVAC_Device Schedule_20240611.pdf', import.meta.url));
const OUT = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
const bytes = readFileSync(FILE);
const mem = () => Math.round(process.memoryUsage().rss / 1e5) / 10;

// 1. generic, unconfigured
let t = performance.now();
const plain = await extractTables(bytes, 'Office_concrete_HVAC_Device Schedule_20240611.pdf');
const plainMs = Math.round(performance.now() - t);

// 2. generic with configuration: a layout profile (what a person, or the AI structure proposal, writes and an authorised user approves)
const PROFILE = {
  layout: 'records', name: 'Granlund device list (record layout)',
  // no quantified groups (the safe-pattern check refuses them): optional parts are written as "(… |)" alternatives
  recordStart: { pattern: '^(G[0-9]{1,2} |)([0-9]{3}) ([A-ZÄÖ]{1,4}) ([0-9XY.]{1,14})( .+|)$', idGroups: [1, 2, 3, 4], nameGroup: 5 },
  section: { pattern: '^(G[0-9]{1,2} |)[0-9]{3} ([A-ZÄÖa-zäö][^0-9]{2,57})$', group: 2 },
  ignore: ['^LAITTEET$', '^Muutos( Toimittaa Asentaa|)$', '^Office_concrete_.{1,80}\\.xlsx$', '^\\d{6}\\.\\w{2,10} .{1,40} \\d{1,3}\\(\\d{1,3}\\)$', '^> '],
  attributes: ['Sijainti', 'Palvelualue', 'Käyttötarkoitus', 'Malli (esimerkki)', 'Malli', 'Valmistaja', 'Tyyppi', 'Käyttötapa'],
  units: ['kW/m³/s', 'dm³/s', 'm³/s', 'dm³', 'm³', 'kPa', 'MPa', 'Pa', 'kW', 'W/m2K', '°C', '%', 'dB(A)', 'dB', 'mm', 'm/s', 'r/s', 'V', 'A'],
};
t = performance.now();
const prof = await extractTables(bytes, 'Office_concrete_HVAC_Device Schedule_20240611.pdf', { profile: PROFILE });
const profMs = Math.round(performance.now() - t);
const table = prof.tables[0];
// Field → property mapping (configuration). Labels keep their meaning: thermal "Lämpöteho/Jäähdytysteho" (heating OR cooling) stays unmapped.
// Custom project properties (configuration): supply and extract airflow are different quantities, not one "airflow".
const CUSTOM = [{ id: 'supply_airflow', label: 'Supply airflow', kind: 'supply_airflow', dimension: 'flow', unit: 'm3/s', hints: [], categories: [], custom: true },
  { id: 'extract_airflow', label: 'Extract airflow', kind: 'extract_airflow', dimension: 'flow', unit: 'm3/s', hints: [], categories: [], custom: true }];
const MAP = [[/^Tuloilmavirta/i, 'supply_airflow'], [/^Poistoilmavirta/i, 'extract_airflow'],
  [/^Liitäntäteho|^Sähköteho|^Ottoteho/i, 'electrical_input_power'], [/^Jännite/i, 'voltage'], [/^Valmistaja$/, 'manufacturer'], [/^Malli( \(esimerkki\))?$/, 'model_number'], [/^Sijainti$/, 'location'],
  [/^Ilmavirta/i, 'airflow'], [/^Nestevirta|^Tuotto|^Virtaama/i, 'water_flow'], [/^Käyttötarkoitus$/, 'system'], [/^Record identifier$/, 'identifier'], [/^Record name$/, 'description'],
];
const used = new Set();
const columns = table.header.map(h => {
  const hit = MAP.find(([re, p]) => re.test(h.label) && (p !== 'voltage' || h.unit === 'V'));
  // one column per property: the first field of each kind (the others stay original, unmapped columns)
  if (!hit || used.has(hit[1])) return { index: h.index, property: null };
  used.add(hit[1]); return { index: h.index, property: hit[1] };
});
const records = buildRecords(table, { status: 'approved', columns, category: null }, { docId: 'vtt-granlund', fileName: 'Office_concrete_HVAC_Device Schedule_20240611.pdf', version: 'v1', versionNumber: 1 }, { custom: CUSTOM });
// Applicability as in the VTT check: a record is "relevant" for a property when it HAS that field (any label of that kind).
const fieldsOf = kind => table.header.filter(h => MAP.some(([re, p]) => p === kind && re.test(h.label) && (p !== 'voltage' || h.unit === 'V'))).map(h => h.index);
const stat = kind => { const idx = fieldsOf(kind); const rel = table.rows.filter(r => idx.some(i => String(r.cells[i] ?? '') !== '' || true) && idx.some(i => r.cells[i] !== undefined)); const has = table.rows.filter(r => idx.some(i => String(r.cells[i] ?? '').trim() !== '')); return { fields: idx.map(i => `${table.header[i].label} [${table.header[i].unitText ?? ''}]`), relevant: rel.length, stated: has.length }; };
// relevant = the record has the field at all: recompute from the original lines (the table has a cell for every record)
const pageLines = (await pdfPages(bytes));
const granlund = parseDeviceSchedule(pageLines, { fileName: 'device schedule' });
const vttCount = kind => { const withK = granlund.devices.filter(d => d.parameters.some(p => p.kind === kind)); return { relevant: withK.length, stated: withK.filter(d => d.parameters.some(p => p.kind === kind && p.value)).length }; };
// generic: relevance by field presence per record (from the profile reader, which keeps only fields a record states)
const genericCount = kind => {
  const idx = fieldsOf(kind);
  const present = table.rows.filter(r => idx.some(i => r.cells[i] !== '' )).length;
  return { ...stat(kind), recordsWithAValue: present };
};
// field presence (value or empty line) needs the raw record fields: re-read with a marker to count presence
const presence = {};
{
  const p2 = { ...PROFILE };
  const lines = pageLines.flatMap(p => p.lines.map(l => ({ page: p.page, l })));
  let cur = null;
  const start = new RegExp(PROFILE.recordStart.pattern);
  for (const { l } of lines) {
    if (start.test(l)) { cur = new Set(); (presence.records ??= []).push(cur); continue; }
    if (!cur) continue;
    for (const [re, p] of MAP) if (re.test(l) && (p !== 'voltage' || / V( |$)/.test(l))) cur.add(p);
  }
  void p2;
}
const relevant = kind => (presence.records ?? []).filter(s => s.has(kind)).length;
const ids = new Set(granlund.devices.map(d => d.deviceId));
const genericIds = new Set(records.map(r => r.identifier));
const out = {
  file: 'Office_concrete_HVAC_Device Schedule_20240611.pdf', pages: pageLines.length,
  unconfigured: { ms: plainMs, tables: plain.tables.length, tableRows: plain.tables.map(x => ({ name: x.name, rows: x.rows.length, header: x.header.map(h => h.label).slice(0, 8) })), limitations: plain.limitations },
  profiled: { ms: profMs, rssMb: mem(), records: records.length, fields: table.header.length, limitations: prof.limitations, numberFormat: table.numberFormat, profile: PROFILE,
    mapping: columns.filter(c => c.property).map(c => `${table.header.find(h => h.index === c.index).label}${table.header.find(h => h.index === c.index).unitText ? ` [${table.header.find(h => h.index === c.index).unitText}]` : ''} → ${c.property}`) },
  granlund: { devices: granlund.devices.length },
  identifiers: { generic: genericIds.size, granlund: ids.size, onlyGeneric: [...genericIds].filter(x => !ids.has(x)).slice(0, 20), onlyGranlund: [...ids].filter(x => !genericIds.has(x)).slice(0, 20) },
  properties: Object.fromEntries(['electrical_input_power', 'voltage', 'airflow', 'supply_airflow', 'extract_airflow', 'water_flow', 'manufacturer'].map(k => {
    const g = records.filter(r => r.props[k]?.state === 'value').length, inv = records.filter(r => r.props[k]?.state === 'invalid').length;
    const vk = { electrical_input_power: 'electrical_input_power', voltage: 'voltage', airflow: 'air_flow', water_flow: 'liquid_flow' }[k];
    return [k, { generic: { recordsWithTheField: relevant(k), stated: g, invalid: inv, examplesInvalid: records.filter(r => r.props[k]?.state === 'invalid').slice(0, 3).map(r => `${r.identifier}: "${r.props[k].raw}"`) }, granlund: vk ? vttCount(vk) : { relevant: granlund.devices.filter(d => d.manufacturer !== undefined).length, stated: granlund.devices.filter(d => d.manufacturer).length } }];
  })),
};
void genericCount; void ratingKind;
// Matching performance on the federated Riverside · VTT models (read-only; ~68k elements). The VTT IFC tags carry
// only generic device codes, so most proposals are expected to be ambiguous or unmatched: no match is confirmed here.
{
  const dir = fileURLToPath(new URL('../.data/project-intelligence/projects/riverside-vtt/models/', import.meta.url));
  if (existsSync(dir)) {
    const t0 = performance.now();
    const models = readdirSync(dir).filter(k => existsSync(join(dir, k, 'meta.json'))).map(k => { const meta = JSON.parse(readFileSync(join(dir, k, 'meta.json'), 'utf8')); return { code: meta.code, versionId: meta.versionId, versionNumber: meta.versionNumber, elements: JSON.parse(readFileSync(join(dir, k, 'elements.json'), 'utf8')).elements, metadata: null }; });
    const loadMs = Math.round(performance.now() - t0);
    const t1 = performance.now();
    const proposals = proposeMatches(records.filter(r => r.identifier), models);
    const matchMs = Math.round(performance.now() - t1);
    out.matching = { federatedElements: models.reduce((n, m) => n + m.elements.length, 0), loadMs, matchMs, rssMb: mem(),
      statuses: proposals.reduce((o, p) => ({ ...o, [p.status]: (o[p.status] ?? 0) + 1 }), {}), examples: proposals.filter(p => p.status !== 'unmatched').slice(0, 3).map(p => ({ id: p.identifier, status: p.status, candidates: p.candidates.length, reason: p.reason })) };
  }
}
console.log(JSON.stringify(out, null, 1));
if (OUT) writeFileSync(OUT, JSON.stringify(out, null, 2));
