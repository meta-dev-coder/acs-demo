/**
 * Deterministic unit and value normalisation for equipment schedules (Phase 2.5.2). It reuses the rule engine's unit
 * table (requirements/rules.mjs UNITS: unit → [dimension, factor to SI]); no arithmetic is left to AI.
 *
 *   unitOf(text)            a written unit ("m³/h", "L/s", "kW", "dm³/s") → canonical key, or {ambiguous|unknown}
 *   parseNumber(text, fmt)  a schedule cell → number, or why not (empty marker, range, ambiguous separator, text)
 *   convert(n, from, to)    only within one dimension; kW ↔ kVA (power vs apparent power) is refused, as is any
 *                           conversion across dimensions (pump head in m vs kPa needs a fluid density).
 * Original values and units are always kept by the caller; these functions never overwrite them.
 */
import { UNITS } from '../requirements/rules.mjs';

const norm = s => String(s ?? '').trim().replace(/\s+/g, '').replace(/[³]/g, '3').replace(/[²]/g, '2').replace(/\^3/g, '3').replace(/\^2/g, '2').replace(/[·.]s/g, '/s');
/** Written forms → canonical key in UNITS. Matching is case-sensitive where case carries meaning (m vs M, W vs w is tolerated). */
const ALIASES = new Map(Object.entries({
  W: 'W', w: 'W', kW: 'kW', KW: 'kW', kw: 'kW', MW: 'MW', VA: 'VA', kVA: 'kVA', KVA: 'kVA', kva: 'kVA',
  V: 'V', v: 'V', kV: 'kV', KV: 'kV', A: 'A', amp: 'A', amps: 'A', Amps: 'A', mA: 'mA', Hz: 'Hz', hz: 'Hz', HZ: 'Hz',
  'l/s': 'l/s', 'L/s': 'l/s', 'ls-1': 'l/s', 'dm3/s': 'dm3/s', 'm3/s': 'm3/s', 'm3/h': 'm3/h', 'm3/hr': 'm3/h', 'cmh': 'm3/h', 'l/min': 'l/min', 'L/min': 'l/min', lpm: 'l/min', 'm3/min': 'm3/min',
  Pa: 'Pa', pa: 'Pa', kPa: 'kPa', KPa: 'kPa', kpa: 'kPa', MPa: 'MPa', bar: 'bar', mbar: 'mbar',
  mm: 'mm', cm: 'cm', m: 'm', km: 'km', kg: 'kg', KG: 'kg', g: 'g', t: 't', tonne: 't', tonnes: 't', mm2: 'mm2', m2: 'm2', m3: 'm3', l: 'l', L: 'l',
  '%': '%', '°C': '°C', degC: '°C', C: '°C', K: 'K', lm: 'lm', rpm: 'rpm', 'r/min': 'rpm', s: 's', min: 'min', h: 'h',
}));
/** Written units that mean different things in different conventions: never converted without a decision. */
const AMBIGUOUS = new Map(Object.entries({ hp: 'horsepower: mechanical (745.7 W) or metric (735.5 W)', HP: 'horsepower: mechanical (745.7 W) or metric (735.5 W)', gpm: 'gallons per minute: US or imperial gallons',
  GPM: 'gallons per minute: US or imperial gallons', ton: 'ton: refrigeration ton (3.517 kW) or mass', TR: 'refrigeration ton or other', mWC: 'metres water column: needs the fluid density to convert to pressure', 'm.w.c.': 'metres water column' }));

/** {unit} (canonical) | {ambiguous: reason} | {unknown: text} | null for no unit. */
export function unitOf(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  if (AMBIGUOUS.has(raw)) return { ambiguous: AMBIGUOUS.get(raw), text: raw };
  const k = norm(raw);
  const u = ALIASES.get(raw) ?? ALIASES.get(k) ?? (UNITS[k] ? k : null);
  return u ? { unit: u, dimension: UNITS[u][0] } : { unknown: raw };
}

/** A unit written inside a header: "Airflow (l/s)", "Airflow [m³/h]", "Airflow, l/s", "Power kW". → {label, unit|null, unitText} */
export function headerUnit(header) {
  const h = String(header ?? '').replace(/\s+/g, ' ').trim();
  const m = /^(.*?)\s*[([]\s*([^()[\]]{1,12})\s*[)\]]\s*$/.exec(h) ?? /^(.*?),\s*([^,\s]{1,8})$/.exec(h) ?? /^(.*\S)\s+([A-Za-zµ°%³/0-9.-]{1,8})$/.exec(h);
  if (m) { const u = unitOf(m[2]); if (u?.unit || u?.ambiguous) return { label: m[1].trim(), unit: u.unit ?? null, ambiguous: u.ambiguous ?? null, unitText: m[2].trim() }; }
  return { label: h, unit: null, unitText: null };
}

const EMPTY = new Map([['', 'blank'], ['-', 'dash'], ['–', 'dash'], ['—', 'dash'], ['n/a', 'not_applicable'], ['na', 'not_applicable'], ['tbc', 'to_be_confirmed'], ['tba', 'to_be_confirmed'], ['tbd', 'to_be_confirmed'], ['?', 'unknown'], ['…', 'unknown']]);

/** The number format a table uses, from its numeric cells: 'point' (2,500.5), 'comma' (0,9 / 2 500,5) or null (cannot tell). */
export function numberFormat(cells) {
  let comma = 0, point = 0;
  for (const c of cells) {
    const s = String(c ?? '').trim();
    if (/^-?\d+,\d{1,2}$|^-?\d+,\d{4,}$|^-?\d{1,3}(?: \d{3})+,\d+$/.test(s)) comma += 1;
    if (/^-?\d+\.\d+$|^-?\d{1,3}(?:,\d{3})+\.\d+$/.test(s)) point += 1;
  }
  return comma && !point ? 'comma' : point && !comma ? 'point' : null;
}

/**
 * A cell → {n} | {empty: kind} | {invalid: reason}. Numbers in spreadsheets arrive as numbers; text follows the table's
 * number format. "2,500" is ambiguous (2.5 or 2500) unless the format is known; a range "10-20" is not one value.
 */
export function parseNumber(raw, fmt = null) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? { n: raw } : { invalid: 'not a finite number' };
  const s = String(raw ?? '').trim();
  const e = EMPTY.get(s.toLowerCase());
  if (e) return { empty: e };
  if (/^-?\d+(?:\.\d+)?\s*(?:-|–|to)\s*-?\d+(?:\.\d+)?$/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) return { invalid: `"${s}" is a range, not one value` };
  if (/^[<>≤≥~≈]/.test(s)) return { invalid: `"${s}" is a bound or an approximation, not one value` };
  // a leading qualifier in brackets, e.g. "(preliminary) 0,9" / "(est.) 12": the number is read and the qualifier kept
  const q = /^\(([^()]{1,24})\)\s*(.+)$/.exec(s);
  if (q && !/^[\d.,\s-]+$/.test(q[1])) { const inner = parseNumber(q[2], fmt); return inner.n !== undefined ? { ...inner, qualifier: q[1].trim() } : inner; }
  let t = s.replace(/ /g, ' ');
  if (/^-?\d{1,3}(?:,\d{3})+$/.test(t) && fmt !== 'comma' && fmt !== 'point') return { invalid: `"${s}": the comma may be a thousands or a decimal separator (number format not established)`, ambiguous: true };
  if (fmt === 'comma') t = t.replace(/(\d) (?=\d{3}\b)/g, '$1').replace(/\./g, '').replace(',', '.');
  else t = t.replace(/(\d),(?=\d{3}\b)/g, '$1');
  if (fmt !== 'comma' && /^-?\d+,\d+$/.test(t)) t = t.replace(',', '.'); // 0,9 in an undetermined table: only one reading is a number
  return /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(t) ? { n: Number(t) } : { invalid: `"${s}" is not a number` };
}

/** n in `from` → `to`, within one dimension only. {n} | {incompatible: reason}. */
export function convert(n, from, to) {
  if (from === to) return { n };
  const a = UNITS[from], b = UNITS[to];
  if (!a || !b) return { incompatible: `unknown unit ${!a ? from : to}` };
  if (a[0] !== b[0]) return { incompatible: `${from} (${a[0].replace('_', ' ')}) cannot be converted to ${to} (${b[0].replace('_', ' ')})${a[0].includes('power') && b[0].includes('power') ? ': kW ↔ kVA needs a power factor' : ''}` };
  return { n: Math.round((n * a[1]) / b[1] * 1e9) / 1e9 };
}
export const dimensionOf = unit => UNITS[unit]?.[0] ?? null;
