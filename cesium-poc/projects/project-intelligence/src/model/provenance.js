/**
 * Where a record came from. Every record Project Intelligence shows carries exactly one of these, and the UI
 * renders it next to the value, so live ACC data, the VTT geometry and demonstration fixtures cannot be confused.
 *
 * Pure data, imported by the browser and the server alike.
 */
export const PROVENANCE = Object.freeze({
  LIVE_ACC: 'LIVE_ACC',
  VTT_SOURCE: 'VTT_SOURCE',
  ACC_MODEL: 'ACC_MODEL',
  MOCK_ACC: 'MOCK_ACC',
  IMPORTED_EVIDENCE: 'IMPORTED_EVIDENCE',
  USER_CONFIRMED: 'USER_CONFIRMED',
  SYNTHETIC_DEMO: 'SYNTHETIC_DEMO',
  VTT_DOCUMENT: 'VTT_DOCUMENT',
  COMPUTED_FINDING: 'COMPUTED_FINDING',
  SIMULATED_WORKFLOW: 'SIMULATED_WORKFLOW',
  SUGGESTED: 'SUGGESTED',
  UNKNOWN: 'UNKNOWN',
});

export const PROVENANCE_INFO = Object.freeze({
  LIVE_ACC: Object.freeze({ label: 'Live ACC', description: 'Read from Autodesk Construction Cloud through APS at the time shown.' }),
  VTT_SOURCE: Object.freeze({ label: 'VTT dataset', description: 'Geometry and properties from the VTT NordicLCA Office Concrete BuildingPermit IFC files, as stored in ACC.' }),
  ACC_MODEL: Object.freeze({ label: 'Project model', description: 'Geometry and properties of an IFC model selected for this project, read from its ACC project.' }),
  MOCK_ACC: Object.freeze({ label: 'MOCK ACC (test)', description: 'Served by the mock ACC test integration from local test files: not a real Autodesk project.' }),
  IMPORTED_EVIDENCE: Object.freeze({ label: 'Imported evidence', description: 'Imported from an external tool (for example a BCF clash export), with its own source and timestamp.' }),
  USER_CONFIRMED: Object.freeze({ label: 'User confirmed', description: 'Entered or confirmed by a named person in this application.' }),
  SYNTHETIC_DEMO: Object.freeze({ label: 'Demo scenario', description: 'Illustrative demonstration record. Not project history and not read from ACC.' }),
  VTT_DOCUMENT: Object.freeze({ label: 'VTT document', description: 'Read from a VTT supporting document in ACC (specification, device schedule, component list), with the page cited.' }),
  COMPUTED_FINDING: Object.freeze({ label: 'Computed finding', description: 'Computed by this platform from the VTT models or documents (model check, geometric intersection). Reproducible; not reviewed by a person unless stated.' }),
  SIMULATED_WORKFLOW: Object.freeze({ label: 'Simulated workflow', description: 'Project workflow information the VTT dataset does not contain (dates, owners, purchase orders, approvals), simulated for the demonstration.' }),
  SUGGESTED: Object.freeze({ label: 'Suggested', description: 'A relationship proposed by matching; needs a person to confirm it.' }),
  UNKNOWN: Object.freeze({ label: 'Unknown', description: 'No evidence is available. Treated as not passed.' }),
});

export const isProvenance = value => Object.prototype.hasOwnProperty.call(PROVENANCE, value);

/** A value with its provenance. `at` is when the evidence was read or recorded (ISO 8601), when known. */
export function sourced(value, provenance, { at = null, source = null, note = null } = {}) {
  if (!isProvenance(provenance)) throw new TypeError(`Unknown provenance "${provenance}".`);
  return { value, provenance, at, source, note };
}

/** Missing evidence is UNKNOWN, never passed. */
export const unknown = reason => ({ value: null, provenance: PROVENANCE.UNKNOWN, at: null, source: null, note: reason });
