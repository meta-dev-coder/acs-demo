/**
 * The extensible engineering property catalogue for equipment schedules (Phase 2.5.2).
 *
 * A property has a QUANTITY KIND as well as a dimension: motor output power, electrical input power, apparent power,
 * heating capacity and cooling capacity are different kinds even where they share a unit (kW), and are never compared
 * or mapped onto each other. `hints` are header terms that make a column a CANDIDATE for the property, never an
 * equivalence; `categories` limit where a property is expected (an empty list means any equipment). Projects add their
 * own properties (custom, stored per project) with the same shape.
 */
import { ApsError } from '../../../../shared/server/aps/oauth.mjs';

export const CATEGORIES = Object.freeze([
  { id: 'air_handling_unit', label: 'Air handling unit', ifc: ['IfcUnitaryEquipment', 'IfcAirToAirHeatRecovery'], hints: ['air handling unit', 'ahu', 'air handler'], prefixes: ['AHU'] },
  { id: 'fan_coil_unit', label: 'Fan coil unit', ifc: ['IfcUnitaryEquipment', 'IfcFan'], hints: ['fan coil', 'fcu'], prefixes: ['FCU'] },
  { id: 'fan', label: 'Fan', ifc: ['IfcFan'], hints: ['fan', 'extract fan', 'supply fan', 'exhaust fan'], prefixes: ['EF', 'SF', 'F', 'TF', 'PF'] },
  { id: 'pump', label: 'Pump', ifc: ['IfcPump'], hints: ['pump', 'circulator', 'booster set'], prefixes: ['P', 'PU', 'CP'] },
  { id: 'chiller', label: 'Chiller', ifc: ['IfcChiller'], hints: ['chiller'], prefixes: ['CH'] },
  { id: 'boiler', label: 'Boiler', ifc: ['IfcBoiler'], hints: ['boiler'], prefixes: ['B', 'BLR'] },
  { id: 'heat_exchanger', label: 'Heat exchanger', ifc: ['IfcHeatExchanger'], hints: ['heat exchanger', 'plate heat exchanger', 'phe'], prefixes: ['HX', 'PHE', 'LS'] },
  { id: 'electrical_panel', label: 'Electrical panel', ifc: ['IfcElectricDistributionBoard'], hints: ['distribution board', 'panel', 'switchboard', 'mcc'], prefixes: ['DB', 'MCC', 'SB', 'MSB'] },
  { id: 'motor', label: 'Motor', ifc: ['IfcElectricMotor'], hints: ['motor'], prefixes: ['M'] },
  { id: 'lighting', label: 'Lighting', ifc: ['IfcLightFixture', 'IfcLamp'], hints: ['luminaire', 'light fitting', 'lighting'], prefixes: ['L', 'LF'] },
  { id: 'plumbing', label: 'Plumbing equipment', ifc: ['IfcSanitaryTerminal', 'IfcTank', 'IfcFlowStorageDevice', 'IfcElectricFlowStorageDevice'], hints: ['water heater', 'calorifier', 'cistern', 'tank', 'booster'], prefixes: ['WH', 'CAL', 'T'] },
  { id: 'fire_protection', label: 'Fire protection', ifc: ['IfcFireSuppressionTerminal', 'IfcDamper', 'IfcAlarm', 'IfcSensor'], hints: ['sprinkler', 'fire damper', 'fire pump', 'hydrant'], prefixes: ['FD', 'SPR', 'FP'] },
  { id: 'valve', label: 'Valve', ifc: ['IfcValve'], hints: ['valve', 'actuator'], prefixes: ['V', 'FV', 'MV'] },
  { id: 'other', label: 'Other equipment', ifc: [], hints: [], prefixes: [] },
]);
export const categoryById = id => CATEGORIES.find(c => c.id === id) ?? null;

const P = (id, label, kind, dimension, unit, hints, categories = [], extra = {}) => Object.freeze({ id, label, kind, dimension, unit, hints, categories, ...extra });
export const PROPERTIES = Object.freeze([
  P('identifier', 'Equipment identifier', 'identifier', null, null, ['equipment id', 'equipment ref', 'tag', 'tag number', 'tag no', 'asset reference', 'asset ref', 'asset id', 'reference', 'ref', 'mark', 'item no', 'device id', 'equipment tag', 'id'], [], { text: true }),
  P('equipment_type', 'Equipment type', 'text', null, null, ['equipment type', 'type', 'equipment', 'item', 'unit type', 'category'], [], { text: true }),
  P('description', 'Description', 'text', null, null, ['description', 'duty', 'service description', 'name'], [], { text: true }),
  P('system', 'System designation', 'text', null, null, ['system', 'system designation', 'serving', 'service', 'system ref'], [], { text: true }),
  P('location', 'Location', 'text', null, null, ['location', 'room', 'area', 'level', 'floor', 'plant room', 'position'], [], { text: true }),
  P('manufacturer', 'Manufacturer', 'text', null, null, ['manufacturer', 'make', 'mfr', 'brand'], [], { text: true }),
  P('supplier', 'Supplier', 'text', null, null, ['supplier', 'vendor', 'distributor'], [], { text: true }),
  P('model_number', 'Model number', 'text', null, null, ['model', 'model number', 'model no', 'model ref', 'product code', 'catalogue number'], [], { text: true }),
  P('quantity', 'Quantity', 'count', null, null, ['qty', 'quantity', 'no off', 'number'], []),
  P('electrical_input_power', 'Electrical input power', 'electrical_input_power', 'power', 'kW', ['input power', 'electrical input', 'electrical power', 'absorbed power', 'power input', 'power consumption', 'electrical load', 'load'], []),
  P('motor_output_power', 'Motor output power', 'motor_output_power', 'power', 'kW', ['motor output', 'motor rating', 'motor power', 'shaft power', 'rated output', 'motor size', 'fan motor', 'pump motor'], ['air_handling_unit', 'fan', 'fan_coil_unit', 'pump', 'motor', 'chiller']),
  P('apparent_power', 'Apparent power', 'apparent_power', 'apparent_power', 'kVA', ['apparent power', 'kva', 'rating kva'], []),
  P('heating_capacity', 'Heating capacity', 'heating_capacity', 'power', 'kW', ['heating capacity', 'heat output', 'heating duty', 'heating load', 'heating output'], ['air_handling_unit', 'fan_coil_unit', 'boiler', 'heat_exchanger', 'plumbing']),
  P('cooling_capacity', 'Cooling capacity', 'cooling_capacity', 'power', 'kW', ['cooling capacity', 'cooling duty', 'cooling load', 'cooling output'], ['air_handling_unit', 'fan_coil_unit', 'chiller']),
  P('voltage', 'Supply voltage', 'voltage', 'voltage', 'V', ['voltage', 'supply voltage', 'volts', 'nominal voltage'], []),
  P('current', 'Current', 'current', 'current', 'A', ['current', 'flc', 'full load current', 'rated current', 'amps', 'running current', 'rating'], []),
  P('frequency', 'Frequency', 'frequency', 'frequency', 'Hz', ['frequency', 'supply frequency'], []),
  P('phase', 'Phases', 'phase', null, null, ['phase', 'phases', 'ph', 'no of phases'], [], { values: [1, 3] }),
  P('airflow', 'Airflow', 'air_flow', 'flow', 'm3/s', ['airflow', 'air flow', 'air volume', 'design airflow', 'supply air volume', 'supply air', 'air quantity', 'volume flow'], ['air_handling_unit', 'fan', 'fan_coil_unit']),
  P('water_flow', 'Water flow', 'liquid_flow', 'flow', 'l/s', ['water flow', 'flow rate', 'design flow', 'duty flow', 'flow', 'liquid flow'], ['pump', 'chiller', 'boiler', 'heat_exchanger', 'plumbing', 'fire_protection', 'valve']),
  P('pressure', 'Pressure', 'pressure', 'pressure', 'kPa', ['pressure', 'operating pressure', 'design pressure'], []),
  P('external_static_pressure', 'External static pressure', 'external_static_pressure', 'pressure', 'Pa', ['external static pressure', 'esp', 'static pressure', 'fan pressure'], ['air_handling_unit', 'fan', 'fan_coil_unit']),
  P('pump_head', 'Pump head', 'pump_head', 'pressure', 'kPa', ['head', 'pump head', 'total head', 'pressure head'], ['pump']),
  P('efficiency', 'Efficiency', 'efficiency', 'ratio', '%', ['efficiency', 'eff'], []),
  P('length', 'Length', 'length', 'length', 'mm', ['length', 'l'], []),
  P('width', 'Width', 'width', 'length', 'mm', ['width', 'w'], []),
  P('height', 'Height', 'height', 'length', 'mm', ['height', 'h'], []),
  P('weight', 'Weight', 'weight', 'mass', 'kg', ['weight', 'mass', 'operating weight', 'dry weight'], []),
  P('luminous_flux', 'Luminous flux', 'luminous_flux', 'luminous_flux', 'lm', ['lumens', 'luminous flux', 'light output'], ['lighting']),
  P('fire_rating', 'Fire rating', 'text', null, null, ['fire rating', 'fire resistance'], ['fire_protection'], { text: true }),
]);
export const propertyById = (id, custom = []) => PROPERTIES.find(p => p.id === id) ?? custom.find(p => p.id === id) ?? null;

/** A custom project property, validated: {id, label, kind, dimension|null, unit|null, categories}. */
export function customProperty(input) {
  const id = String(input?.id ?? '').trim();
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(id) || PROPERTIES.some(p => p.id === id)) throw new ApsError('INVALID', 400, 'A custom property needs a new lower-case id (letters, digits, _).');
  const label = String(input.label ?? '').trim().slice(0, 80);
  if (!label) throw new ApsError('INVALID', 400, 'A custom property needs a label.');
  return { id, label, kind: id, dimension: input.dimension ? String(input.dimension) : null, unit: input.unit ? String(input.unit) : null, hints: [], categories: (input.categories ?? []).map(String).filter(c => categoryById(c)), custom: true, text: !input.dimension };
}

const tokens = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9äöå]+/g, ' ').trim();
/** Header-term match strength of a property for a header label (0 none … 3 the whole label is a hint). */
export function hintScore(prop, label) {
  const l = tokens(label);
  if (!l) return 0;
  let best = 0;
  for (const h of prop.hints) {
    const t = tokens(h);
    if (l === t) best = Math.max(best, 3);
    else if (` ${l} `.includes(` ${t} `)) best = Math.max(best, t.split(' ').length > 1 ? 2 : 1);
  }
  return best;
}

/** Equipment category from text (a sheet name, a table title or a type value) and an identifier prefix. */
export function categoryFromText(text) {
  const l = ` ${tokens(text)} `;
  const hits = CATEGORIES.filter(c => c.hints.some(h => l.includes(` ${tokens(h)} `)) || c.hints.some(h => l.includes(` ${tokens(h)}s `)));
  // the longest hint wins ("fan coil" over "fan")
  hits.sort((a, b) => Math.max(...b.hints.map(h => (l.includes(` ${tokens(h)}`) ? h.length : 0))) - Math.max(...a.hints.map(h => (l.includes(` ${tokens(h)}`) ? h.length : 0))));
  return hits[0]?.id ?? null;
}
export function categoryFromIdentifier(id) {
  const m = /^([A-Za-z]{1,4})[\s._-]*\d/.exec(String(id ?? '').trim());
  if (!m) return null;
  const p = m[1].toUpperCase();
  const hits = CATEGORIES.filter(c => c.prefixes.includes(p));
  return hits.length === 1 ? hits[0].id : null; // a prefix shared by categories is not evidence
}
