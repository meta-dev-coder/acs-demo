/**
 * The property catalogue of a project's models (Phase 2.5.1): which IFC classes exist, and for each property (instance
 * and type level, from the metadata extraction; merged level when only the conversion exists) how many elements of
 * which classes carry it, how many are empty, sample values, data types and units. Built from the cached model data
 * only (nothing is sent anywhere), and used for property-mapping suggestions, the rule editor and AI drafting.
 */
const ATTRS = ['Name', 'LongName', 'ObjectType', 'Tag', 'Description', 'PredefinedType'];
const ATTR_KEY = { Name: 'name', ObjectType: 'objectType', Tag: 'tag', Description: 'description', PredefinedType: 'predefinedType' };
const empty = v => v === null || v === undefined || (typeof v === 'string' && !v.trim());

export function buildCatalogue(models) {
  return { models: models.map(m => {
    const classes = {}, props = new Map(), attrs = Object.fromEntries(ATTRS.map(a => [a, { count: 0, empty: 0, byClass: {} }]));
    let withMaterial = 0, withClassification = 0; const systems = {};
    const add = (key, base, cls, p) => {
      const e = props.get(key) ?? { ...base, count: 0, empty: 0, byClass: {}, samples: [], types: new Set(), units: new Set() };
      e.count += 1; e.byClass[cls] = (e.byClass[cls] ?? 0) + 1;
      const v = p && typeof p === 'object' && 'v' in p ? p.v : p;
      if (empty(v)) e.empty += 1; else if (e.samples.length < 5 && !e.samples.includes(String(v).slice(0, 60))) e.samples.push(String(v).slice(0, 60));
      if (p?.t) e.types.add(p.t); if (p?.u) e.units.add(p.u);
      props.set(key, e);
    };
    for (const el of m.elements) {
      if (!el.globalId) continue;
      const cls = el.ifcClass; classes[cls] = (classes[cls] ?? 0) + 1;
      const md = m.metadata?.elements?.[el.globalId];
      for (const a of ATTRS) { const v = md ? md.attributes?.[a] : el[ATTR_KEY[a]]; if (v === undefined) continue; attrs[a].count += 1; attrs[a].byClass[cls] = (attrs[a].byClass[cls] ?? 0) + 1; if (empty(v)) attrs[a].empty += 1; }
      if (md) {
        for (const [ps, pp] of Object.entries(md.instance ?? {})) for (const [n, p] of Object.entries(pp)) add(`instance:${ps}.${n}`, { level: 'instance', pset: ps, name: n }, cls, p);
        for (const [ps, pp] of Object.entries(md.type?.props ?? {})) for (const [n, p] of Object.entries(pp)) add(`type:${ps}.${n}`, { level: 'type', pset: ps, name: n }, cls, p);
        for (const [ps, pp] of Object.entries(md.quantities ?? {})) for (const [n, p] of Object.entries(pp)) add(`quantity:${ps}.${n}`, { level: 'quantity', pset: ps, name: n }, cls, p);
        if (md.materials?.some(x => x.name)) withMaterial += 1;
        if (md.classifications?.length) { withClassification += 1; for (const c of md.classifications) systems[c.system ?? '?'] = (systems[c.system ?? '?'] ?? 0) + 1; }
      } else for (const [ps, pp] of Object.entries(el.properties ?? {})) for (const [n, v] of Object.entries(pp ?? {})) add(`any:${ps}.${n}`, { level: 'any', pset: ps, name: n }, cls, v);
    }
    return { code: m.code, discipline: m.discipline, versionNumber: m.versionNumber, metadata: Boolean(m.metadata), elements: m.elements.length, classes, attributes: attrs,
      properties: [...props.values()].map(p => ({ ...p, types: [...p.types], units: [...p.units] })).sort((a, b) => b.count - a.count), materials: { elements: withMaterial }, classifications: { elements: withClassification, systems } };
  }) };
}

const TOKENS = s => String(s ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 1);
const SYN = { identifier: ['id', 'identifier', 'tag', 'code', 'ref', 'reference', 'number', 'no'], number: ['number', 'no', 'nr', 'num', 'code', 'id'], manufacturer: ['manufacturer', 'make', 'supplier', 'brand'],
  asset: ['asset', 'equipment', 'device', 'item'], room: ['room', 'space'], rating: ['rating', 'class', 'resistance'], fire: ['fire'] };

/**
 * Candidate properties for a semantic field (e.g. "asset identifier" on IfcElectricDistributionBoard), with coverage on
 * those classes. Suggestions only: a person chooses. GlobalId is never offered (it is not a client identifier), and a
 * result is marked ambiguous when two candidates score alike.
 */
export function suggestMappings(catalogue, { label, entities = [] }) {
  const want = TOKENS(label);
  const expanded = new Set(want.flatMap(t => [t, ...(SYN[t] ?? [])]));
  const out = [];
  for (const m of catalogue.models) {
    const relevant = entities.length ? entities : Object.keys(m.classes);
    const total = relevant.reduce((s, c) => s + (m.classes[c] ?? 0), 0);
    if (!total) continue;
    const consider = [...m.properties.map(p => ({ target: { kind: 'property', level: p.level === 'quantity' ? 'any' : p.level, pset: p.pset, name: p.name }, label: `${p.pset}.${p.name}${p.level !== 'any' ? ` (${p.level})` : ''}`, byClass: p.byClass, empty: p.empty, count: p.count, samples: p.samples, tokens: [...TOKENS(p.pset), ...TOKENS(p.name)] })),
      ...Object.entries(m.attributes).filter(([a]) => a !== 'PredefinedType').map(([a, s]) => ({ target: { kind: 'attribute', name: a }, label: `IFC attribute ${a}`, byClass: s.byClass, empty: s.empty, count: s.count, samples: [], tokens: TOKENS(a) }))];
    for (const c of consider) {
      const covered = relevant.reduce((s, cls) => s + (c.byClass[cls] ?? 0), 0);
      if (!covered) continue;
      const nameHits = c.tokens.filter(t => expanded.has(t)).length;
      const exact = want.filter(t => c.tokens.includes(t)).length;
      if (!nameHits) continue;
      const score = exact * 3 + nameHits + covered / total;
      out.push({ model: m.code, target: c.target, label: c.label, samples: c.samples, coverage: covered / total, applicableElements: total, withValue: covered - Math.min(c.empty, covered), score: Math.round(score * 100) / 100 });
    }
  }
  out.sort((a, b) => b.score - a.score);
  const ambiguous = out.length > 1 && out[0].score - out[1].score < 1 && out[0].label !== out[1].label;
  return { label, entities, candidates: out.slice(0, 12), ambiguous, note: ambiguous ? 'Several properties fit about equally well: choose the one the project means.' : out.length ? null : 'No property of the processed models matches this field: it may require additional model data.' };
}

/** A compact catalogue for AI drafting: only the classes a requirement names, top properties, no element data. */
export function catalogueForDrafting(catalogue, entities, { maxProps = 40 } = {}) {
  const out = [];
  for (const m of catalogue.models) {
    const cls = entities.length ? entities.filter(c => m.classes[c]) : Object.keys(m.classes).slice(0, 12);
    if (!cls.length) continue;
    out.push({ model: m.code, discipline: m.discipline, classes: Object.fromEntries(cls.map(c => [c, m.classes[c]])), metadataExtracted: m.metadata,
      properties: m.properties.filter(p => cls.some(c => p.byClass[c])).slice(0, maxProps).map(p => ({ level: p.level, pset: p.pset, name: p.name, elements: cls.reduce((s, c) => s + (p.byClass[c] ?? 0), 0), empty: p.empty, samples: p.samples.slice(0, 3), types: p.types, units: p.units })),
      materials: m.materials, classifications: m.classifications });
  }
  return out;
}
