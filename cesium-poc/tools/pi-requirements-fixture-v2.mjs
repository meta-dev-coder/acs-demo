/**
 * `node tools/pi-requirements-fixture-v2.mjs`
 *
 * Phase 2.5.1 dynamic-behaviour test data: a corrected SECOND VERSION of the fictional Harbourview MEP test model,
 * written next to (never over) the original: requirements/models/versions/HC-MEP-RQ-V2.ifc. It is derived from
 * HC-MEP-RQ.ifc by exact line replacements, each asserted, so the change set is explicit:
 *   DB-02  HC_AssetData.AssetID  EL-0001 (duplicate) → EL-0002
 *   DB-03  HC_AssetData.AssetID  (no value)          → EL-0003
 *   AHU-03 HC_Electrical.MotorPower  0 W            → 2200 W
 * Everything else (AHU-03 and P-01 without a manufacturer, the damper, geometry, GlobalIds) is unchanged.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../projects/project-intelligence/scenario/agnostic-harbourview/requirements/models/', import.meta.url));
let text = readFileSync(join(DIR, 'HC-MEP-RQ.ifc'), 'utf8');
const CHANGES = [
  ["#60=IFCPROPERTYSINGLEVALUE('AssetID',$,IFCLABEL('EL-0001'),$);", "#60=IFCPROPERTYSINGLEVALUE('AssetID',$,IFCLABEL('EL-0002'),$);"],
  ["#74=IFCPROPERTYSINGLEVALUE('AssetID',$,$,$);", "#74=IFCPROPERTYSINGLEVALUE('AssetID',$,IFCLABEL('EL-0003'),$);"],
  ["#134=IFCPROPERTYSINGLEVALUE('MotorPower',$,IFCPOWERMEASURE(0.),$);", "#134=IFCPROPERTYSINGLEVALUE('MotorPower',$,IFCPOWERMEASURE(2200.),$);"],
  ["FILE_NAME('HC-MEP-RQ.ifc','2026-12-01T10:00:00'", "FILE_NAME('HC-MEP-RQ.ifc','2026-12-05T10:00:00'"],
];
for (const [from, to] of CHANGES) {
  if (text.split(from).length !== 2) throw new Error(`Expected exactly one occurrence of: ${from}`);
  text = text.replace(from, to);
}
mkdirSync(join(DIR, 'versions'), { recursive: true });
writeFileSync(join(DIR, 'versions', 'HC-MEP-RQ-V2.ifc'), text);
console.log(`wrote ${join(DIR, 'versions', 'HC-MEP-RQ-V2.ifc')} (${CHANGES.length} changes)`);
