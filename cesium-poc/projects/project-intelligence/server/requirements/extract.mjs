/**
 * Generic requirement extraction (Phase 2.5.1) from any parsed document (PDF, DOCX, XLSX, CSV, TXT: knowledge/parse.mjs).
 *
 * Deterministic first:
 *   - requirement TABLES are recognised by their columns (id / requirement / applies to / information / criteria / unit /
 *     discipline / responsible, with synonyms), one requirement per row;
 *   - PROSE is split into sentences and each sentence is typed by its wording: mandatory (shall / must / is required),
 *     recommendation (should / recommended / where practicable), guidance (may / can), example (for example / e.g.),
 *     definition (means / is defined as). Only mandatory statements become requirements a rule may check; the others are
 *     kept as context (definitions are used to clarify applicability, never to invent a rule).
 * Nothing is taken from any project's wording: the vocabulary below is generic BIM / construction English.
 * AI (optional, aiStructure) only ADDS structure to extracted sentences or proposes sentences the patterns missed; every
 * AI item must quote its sentence verbatim and stays "ai_suggested" until a person confirms it.
 */
import { createHash } from 'node:crypto';

const sha = s => createHash('sha256').update(s).digest('hex');
const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Generic object vocabulary → IFC entities (suggestions a rule author confirms; nothing project-specific). */
export const OBJECT_TERMS = [
  [/\bfire[- ]?dampers?\b/i, ['IfcDamper'], 'Mechanical'],
  [/\bdoors?(sets?)?\b/i, ['IfcDoor'], 'Architecture'], [/\bwindows?\b/i, ['IfcWindow'], 'Architecture'],
  [/\b(rooms?|spaces?)\b/i, ['IfcSpace'], 'Architecture'], [/\bstairs?\b/i, ['IfcStair'], 'Architecture'], [/\bcurtain walls?\b/i, ['IfcCurtainWall'], 'Architecture'],
  [/\bwalls?\b/i, ['IfcWall'], 'Architecture'], [/\b(slabs?|floor slabs?)\b/i, ['IfcSlab'], 'Structural'], [/\bcolumns?\b/i, ['IfcColumn'], 'Structural'], [/\bbeams?\b/i, ['IfcBeam'], 'Structural'],
  [/\bfootings?|foundations?\b/i, ['IfcFooting'], 'Structural'],
  [/\b(electrical panels?|distribution boards?|switchboards?|panelboards?)\b/i, ['IfcElectricDistributionBoard'], 'Electrical'],
  [/\b(luminaires?|light fittings?|light fixtures?)\b/i, ['IfcLightFixture'], 'Electrical'], [/\bcable trays?\b/i, ['IfcCableCarrierSegment'], 'Electrical'],
  [/\bmechanical equipment\b/i, ['IfcUnitaryEquipment', 'IfcPump', 'IfcFan', 'IfcBoiler', 'IfcChiller'], 'Mechanical'],
  [/\b(air handling units?|ahus?)\b/i, ['IfcUnitaryEquipment'], 'Mechanical'], [/\bpumps?\b/i, ['IfcPump'], 'Mechanical'], [/\bfans?\b/i, ['IfcFan'], 'Mechanical'],
  [/\bducts?(work)?\b/i, ['IfcDuctSegment'], 'Mechanical'], [/\bpipes?(work)?\b/i, ['IfcPipeSegment'], 'Plumbing'], [/\bsprinklers?\b/i, ['IfcFireSuppressionTerminal'], 'Fire Protection'],
  [/\b(storeys?|levels?)\b/i, ['IfcBuildingStorey'], null],
];
const MANUAL = /\b(accessible|inspect(ion|ed)?|on site|visual(ly)?|commission(ed|ing)?|maintenance access|witness(ed)?|installed (correctly|in accordance))\b/i;
const SPECIALISED = /\b(calculat(e|ion|ed)|analys(is|ed)|simulat(e|ion)|clash(es)?|clearance|distance between|structural adequacy|demonstrate .* by|daylight|acoustic|thermal performance|load(ing)? capacity)\b/i;

/** What kind of statement a sentence is (only "mandatory" can become an executable requirement). */
export function statementType(s) {
  const t = norm(s);
  if (/^(for example|e\.g\.|example)\b/i.test(t)) return 'example';
  if (/^[^,]{2,80}\b(means|is defined as|refers to)\b/i.test(t)) return 'definition';
  if (/\b(shall|must)\b(?! not be required)|\b(is|are) required\b|\brequired to\b/i.test(t)) return 'mandatory';
  if (/\b(should|is recommended|are recommended|where practicable|preferably)\b/i.test(t)) return 'recommendation';
  if (/\b(may|can|could)\b/i.test(t)) return 'guidance';
  return null;
}

const sentences = text => norm(text).split(/(?<=[.;!?])\s+(?=[A-Z(])/).map(norm).filter(s => s.length > 12);

/** The structured fields a requirement sentence states (all optional; nothing inferred beyond the words). */
export function structure(text) {
  const t = norm(text);
  const entities = [], disciplines = [];
  for (const [re, ents, d] of OBJECT_TERMS) if (re.test(t)) { for (const e of ents) if (!entities.includes(e)) entities.push(e); if (d && !disciplines.includes(d)) disciplines.push(d); if (entities.length) break; }
  for (const m of t.matchAll(/\b(Ifc[A-Z][A-Za-z]+)\b/g)) if (!entities.includes(m[1])) entities.unshift(m[1]);
  const property = /\b((?:Pset|Qto|[A-Z]{2,6})_[A-Za-z0-9]+)\.([A-Za-z][A-Za-z0-9 ]{1,40}?)\b(?=[\s.,;)]|$)/.exec(t);
  const information = property ? `${property[1]}.${property[2]}` : /\b(?:have|has|state|record|include|carry|provide)\s+(?:a|an|the|its)?\s*(.{3,80}?)(?=\s+(?:recorded|stated|using|in the|in accordance|with its|$)|[.,;]|$)/i.exec(t)?.[1] ?? null;
  const unitM = /\b(\d+(?:[.,]\d+)?)\s*(mm|cm|m|kW|W|MW|A|V|kV|l\/s|m3\/h|Pa|kPa|kg|min|h|°C)\b/.exec(t);
  const criteria = [/\b(at least|not less than|minimum of|at most|not more than|maximum of)\s+[^.,;]+/i, /\bin the format\s+[^.,;]+/i, /\busing\s+[^.,;]+/i, /\brated\s+[A-Z]{1,4}\d+/, /\bunique\b/i]
    .map(re => re.exec(t)?.[0]).filter(Boolean);
  const responsible = /\b(?:by|responsibility of) the ([A-Z][A-Za-z ]{2,40}?(?:manager|engineer|lead|designer|coordinator|architect|contractor))\b/.exec(t)?.[1] ?? null;
  return { entities, disciplines, information: information ? norm(information) : null, propertyRef: property ? { pset: property[1], name: property[2].trim() } : null,
    criteria: criteria.length ? criteria.join('; ') : null, unit: unitM?.[2] ?? null, value: unitM ? Number(unitM[1].replace(',', '.')) : null, responsibleRole: responsible };
}

/** The initial validation capability of a requirement (refined when a rule is drafted / approved). */
export function initialCapability(req, availableClasses = null) {
  if (req.statementType !== 'mandatory') return { capability: 'not_a_requirement', basis: `${req.statementType}: kept as context, not checked` };
  if (MANUAL.test(req.text)) return { capability: 'manual_review', basis: 'needs inspection or judgement outside the model' };
  if (SPECIALISED.test(req.text)) return { capability: 'specialised_capability', basis: 'needs a calculation, analysis or geometric capability the rule engine does not have' };
  if (!req.entities.length) return { capability: 'unsupported', basis: 'the requirement names no model object the engine can select' };
  if (availableClasses && !req.entities.some(e => availableClasses.has(e))) return { capability: 'not_applicable_to_models', basis: `no ${req.entities.join(' / ')} in the processed models` };
  if (/\b(fire[- ]rated|applicable|where (required|needed)|if any|as appropriate)\b/i.test(req.text) && !req.definitionRefs?.length) return { capability: 'after_applicability_clarification', basis: 'which elements the requirement applies to is not defined in the model terms' };
  if (req.propertyRef || /\b(classification|material)\b/i.test(req.text)) return { capability: 'automatic', basis: 'names a property, classification or material the operators can check (pending an approved rule)' };
  return { capability: 'after_property_mapping', basis: `"${req.information ?? 'the information'}" must be mapped to a model property` };
}

const TABLE = { id: ['requirement id', 'req id', 'id', 'ref', 'reference', 'clause', 'no.', 'no'], text: ['requirement', 'requirement text', 'description', 'statement'],
  appliesTo: ['applies to', 'element', 'elements', 'object', 'entity', 'ifc entity', 'ifc class'], information: ['information', 'property', 'parameter', 'attribute', 'data', 'required information'],
  criteria: ['criteria', 'acceptance criteria', 'acceptance', 'value', 'required value'], unit: ['unit', 'units'], discipline: ['discipline'], responsible: ['responsible', 'responsible role', 'owner'] };
const col = (header, names) => header.find(h => names.includes(String(h).trim().toLowerCase()));

/**
 * Requirements of one parsed document. `doc`: {docId, version, fileName, restricted}. Returns statements of every type;
 * each has a stable id (document + section + object signature + ordinal, or the table's own id), so a later version of
 * the same document updates rather than duplicates it.
 */
export function extractRequirements(parsed, doc, { availableClasses = null } = {}) {
  const out = [];
  const seen = new Map();
  const definitions = [];
  const push = (r) => {
    const key = r.clause ? `clause:${r.clause}` : `${r.section}|${r.entities.join(',') || r.text.slice(0, 40)}`;
    const n = (seen.get(key) ?? 0) + 1; seen.set(key, n);
    const id = `RQ-${sha(`${doc.docId}|${key}|${n}`).slice(0, 10)}`;
    out.push({ ...r, id, docId: doc.docId, docVersion: doc.version, fileName: doc.fileName, restricted: Boolean(doc.restricted), textHash: sha(norm(r.text)).slice(0, 16) });
  };
  for (const b of parsed.blocks) {
    if (b.kind === 'table') {
      const h = b.header ?? [];
      const c = Object.fromEntries(Object.entries(TABLE).map(([k, names]) => [k, col(h, names)]));
      if (!c.text) continue;
      for (const row of b.rows) {
        const cells = row.cells ?? row;
        const text = norm(cells[c.text]);
        if (!text) continue;
        const s = structure(`${text} ${cells[c.information] ?? ''}`);
        const ents = c.appliesTo && /Ifc[A-Z]/.test(cells[c.appliesTo] ?? '') ? String(cells[c.appliesTo]).split(/[;,\s]+/).filter(x => /^Ifc[A-Z]/.test(x)) : s.entities;
        const info = norm(cells[c.information] ?? '') || s.information;
        const pr = /^([A-Za-z0-9]+_[A-Za-z0-9]+)\.(.+)$/.exec(info ?? '');
        push({ clause: norm(cells[c.id] ?? '') || null, title: text.slice(0, 120), text, statementType: statementType(text) ?? 'mandatory', section: b.section ?? null, location: `${b.location}, row ${row.row}`, excerpt: text,
          method: 'table', entities: ents, disciplines: c.discipline && cells[c.discipline] ? [norm(cells[c.discipline])] : s.disciplines, information: info, propertyRef: pr ? { pset: pr[1], name: pr[2].trim() } : s.propertyRef,
          criteria: norm(cells[c.criteria] ?? '') || s.criteria, unit: norm(cells[c.unit] ?? '') || s.unit, value: s.value, responsibleRole: norm(cells[c.responsible] ?? '') || null });
      }
      continue;
    }
    if (b.kind !== 'paragraph') continue;
    for (const sentence of sentences(b.text)) {
      const type = statementType(sentence);
      if (!type) continue;
      const clause = /^((?:[A-Z]{1,4}[-.]?)?\d+(?:\.\d+){0,3})[.)]?\s+[A-Z]/.exec(sentence)?.[1] ?? null;
      const s = structure(sentence);
      if (type === 'definition') definitions.push({ term: norm(/^(.{2,60}?)\s+(means|is defined as|refers to)\b/i.exec(sentence)?.[1] ?? '').toLowerCase(), text: sentence, location: b.location });
      push({ clause, title: sentence.replace(/^((?:[A-Z]{1,4}[-.]?)?\d+(?:\.\d+){0,3})[.)]?\s+/, '').slice(0, 120), text: sentence, statementType: type, section: b.section ?? null, location: b.location, excerpt: sentence, method: 'pattern', ...s });
    }
  }
  // Applicability terms defined in the same document (e.g. "Fire-rated door means … HC_DoorData.FireDoor = TRUE").
  for (const r of out) {
    r.definitionRefs = definitions.filter(d => d.term && d.term.length > 3 && r.text.toLowerCase().includes(d.term) && d.text !== r.text).map(d => ({ term: d.term, text: d.text, location: d.location }));
    const cap = initialCapability(r, availableClasses);
    r.capability = cap.capability; r.capabilityBasis = cap.basis;
  }
  return out;
}

/** Requirements that state different criteria for the same objects and information: preserved and flagged, never resolved. */
export function conflicts(reqs) {
  const groups = new Map();
  for (const r of reqs.filter(x => x.statementType === 'mandatory' && x.current !== false)) {
    const value = /\b(FD\d+|EI\s?\d+|R\d+|\d+(?:\.\d+)?\s*(?:mm|m|kW|W|A|min))\b/.exec(`${r.criteria ?? ''} ${r.text}`)?.[1];
    if (!value || !r.entities.length) continue;
    const key = `${r.entities.slice().sort().join(',')}|${String(r.propertyRef ? `${r.propertyRef.pset}.${r.propertyRef.name}` : r.information ?? '').toLowerCase().replace(/[^a-z.]/g, '')}`;
    groups.set(key, [...(groups.get(key) ?? []), { id: r.id, value: value.replace(/\s/g, ''), text: r.text, fileName: r.fileName, location: r.location }]);
  }
  return [...groups.values()].filter(g => new Set(g.map(x => x.value)).size > 1).map(g => ({ requirements: g, note: `Different values (${[...new Set(g.map(x => x.value))].join(' vs ')}) stated for the same objects: not resolved automatically.` }));
}
