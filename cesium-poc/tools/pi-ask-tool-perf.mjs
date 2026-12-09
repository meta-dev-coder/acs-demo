/**
 * `PI_ADMIN_KEY=… node tools/pi-ask-tool-perf.mjs [out.json]` — per-tool latency of the Ask the Twin tools (server started
 * with PI_ASK_TOOL_DEBUG=on). Five runs per case; the first run is reported separately (cold caches).
 */
import { writeFileSync } from 'node:fs';
const KEY = process.env.PI_ADMIN_KEY ?? '';
const CASES = [
  ['riverside-vtt', 'get_readiness', { status: 'ALL' }], ['riverside-vtt', 'get_readiness', { start_from: '2026-12-14', start_to: '2026-12-31', status: 'ALL' }], ['riverside-vtt', 'investigate_activity', { activity_id: 'ACT-105' }],
  ['riverside-vtt', 'get_coordination_findings', {}], ['riverside-vtt', 'search_project', { query: 'electrical installation level 2' }], ['riverside-vtt', 'search_documents', { query: 'intended use' }],
  ['riverside-vtt', 'get_document', { document: 'Riverside_Project_Governance_P01.docx' }], ['riverside-vtt', 'get_information_delivery', {}], ['riverside-vtt', 'trace_dependencies', { record_id: 'ACT-105', depth: 6 }],
  ['riverside-vtt', 'query_model', { ifc_class: 'IfcWall', storey: 'Level 1' }], ['riverside-vtt', 'query_model', { model: 'HVAC', ifc_class: 'IfcAirTerminal', property: { name: 'FI_Productcode', condition: 'missing' } }],
  ['riverside-vtt', 'get_model_findings', {}], ['riverside-vtt', 'get_versions', {}], ['riverside-vtt', 'get_governance', { topic: 'roles' }], ['riverside-vtt', 'get_data_quality', {}],
  ['harbourview-clinic-requirements', 'get_requirements', {}], ['harbourview-clinic-requirements', 'get_validation_results', {}], ['harbourview-clinic-requirements', 'get_validation_results', { view: 'failed_elements', rule_id: 'RL-002' }],
  ['harbourview-clinic-equipment', 'get_equipment', {}], ['harbourview-clinic-equipment', 'get_equipment', { view: 'sum', property: 'electrical_input_power' }], ['harbourview-clinic-equipment', 'get_equipment', { view: 'profile', identifier: 'AHU-02' }],
];
const out = [];
for (const [project, name, input] of CASES) {
  const ms = [];
  for (let i = 0; i < 5; i += 1) {
    const t0 = Date.now();
    const r = await fetch('http://localhost:5199/api/project-intelligence/intel/ask/tool', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pi-project': project, 'x-pi-admin-key': KEY }, body: JSON.stringify({ name, input }) }).then(x => x.json());
    if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.error)}`);
    ms.push({ server: r.ms, wall: Date.now() - t0, bytes: JSON.stringify(r.result).length });
  }
  const warm = ms.slice(1).map(m => m.server).sort((a, b) => a - b);
  out.push({ project, tool: name, input, coldMs: ms[0].server, warmMedianMs: warm[Math.floor(warm.length / 2)], warmMaxMs: warm.at(-1), resultChars: ms[0].bytes });
  console.log(`${name.padEnd(26)} ${project.padEnd(34)} cold ${String(ms[0].server).padStart(5)} ms · warm median ${String(warm[Math.floor(warm.length / 2)]).padStart(4)} ms · max ${String(warm.at(-1)).padStart(4)} ms · ${ms[0].bytes} chars  ${JSON.stringify(input).slice(0, 60)}`);
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 2));
