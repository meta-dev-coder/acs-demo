/**
 * Entity search for Ask the Twin: ordinary language → candidate project records with stable ids.
 *
 * Generic AEC normalisation only (no project names, ids or questions): storey words ("second floor", "Level_02",
 * "2nd storey" → level 2), discipline and trade synonyms (electricians → electrical / ELE), IFC class vocabulary
 * ("cable tray" ↔ IfcCableCarrierSegment), dates ("15 December" → the 12-15 of any year). Scoring is an IDF-weighted
 * token overlap plus an exact-id bonus; the LLM receives the top candidates with what matched, never the whole project,
 * and decides (or asks) when several match.
 */
const ORDINAL = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, ground: 0 };
const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
/** Synonym groups: any member matches any other (lower case, single tokens). */
const GROUPS = [
  ['electrical', 'electric', 'electricians', 'electrician', 'ele', 'elec', 'power', 'lighting'],
  ['mechanical', 'hvac', 'ventilation', 'ductwork', 'mech', 'air'],
  ['duct', 'ducts', 'ductsegment', 'ductwork'], ['tray', 'trays', 'cablecarriersegment', 'cablecarrier', 'cablecarriers'], ['pipe', 'pipes', 'pipework', 'pipesegment', 'piping'],
  ['structural', 'struc', 'str', 'structure'], ['beam', 'beams'], ['wall', 'walls'], ['slab', 'slabs'], ['column', 'columns'],
  ['architecture', 'architectural', 'ark', 'arch'], ['plumbing', 'drainage', 'sanitary'], ['fire', 'sprinkler', 'sprinklers'],
  ['installation', 'install', 'installing', 'installed', 'fit'], ['clash', 'clashes', 'intersection', 'intersections', 'collision'],
  ['schedule', 'schedules'], ['board', 'boards', 'switchboard', 'switchboards', 'panel', 'panels', 'distributionboard'],
  ['model', 'models', 'ifc'], ['review', 'reviews', 'approval'], ['drawing', 'drawings', 'layout', 'layouts'], ['input', 'inputs', 'information'],
  ['delivery', 'deliveries', 'procurement', 'supply'], ['basement', 'cellar', 'kellari'], ['roof', 'rooftop'],
];
const SYN = new Map();
for (const g of GROUPS) for (const w of g) SYN.set(w, [...new Set([...(SYN.get(w) ?? []), ...g])]);
const STOP = new Set('a an the of on in at to for and or is are be can we our it its this that these those what which who whom how why when where any there with from by as do does did will would should could start started starting ready going ahead planned about me my i you your show tell give list find please'.split(' '));

/** Text → normalised tokens (levels, ordinals, ids, dates). */
export function tokens(text) {
  let s = String(text ?? '').toLowerCase().replace(/[‐-―]/g, '-');
  s = s.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => ` md${m}${d} `);
  s = s.replace(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\b/g, (all, d, mon) => (MONTHS[mon] ? ` md${String(MONTHS[mon]).padStart(2, '0')}${String(d).padStart(2, '0')} ` : all));
  s = s.replace(/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\b/g, (all, mon, d) => (MONTHS[mon] ? ` md${String(MONTHS[mon]).padStart(2, '0')}${String(d).padStart(2, '0')} ` : all));
  s = s.replace(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|ground)[\s-]+(floor|level|storey|story)\b/g, (_, o) => ` level${ORDINAL[o]} `);
  s = s.replace(/\b(\d{1,2})(?:st|nd|rd|th)[\s-]+(floor|level|storey|story)\b/g, (_, n) => ` level${Number(n)} `);
  s = s.replace(/\b(?:level|floor|storey|story|kerros|lvl|l)[\s_-]*0*(\d{1,2})\b/g, (_, n) => ` level${Number(n)} `);
  s = s.replace(/\b0*(\d{1,2})[\s_-]*(?:kerros)\b/g, (_, n) => ` level${Number(n)} `);
  s = s.replace(/\b([a-z]{2,4})[\s-]?(\d{2,4})\b/g, (all, p, n) => ` ${p}${n} ${all} `); // "act 105" / "ACT-105" → act105
  s = s.replace(/ifc([a-z]+)/g, (_, c) => ` ${c} `); // IfcCableCarrierSegment → cablecarriersegment
  return s.split(/[^a-z0-9]+/).filter(t => t && !STOP.has(t) && (t.length > 1 || /\d/.test(t)));
}
const expand = t => SYN.get(t) ?? [t];

/**
 * Search `entities` ({ id, kind, title, text, dates?: string[] }) for `query`.
 * → [{ id, kind, title, score, matched: [query terms that matched] }] (score > 0, best first)
 */
export function searchEntities(query, entities, { kinds = null, limit = 8 } = {}) {
  const q = [...new Set(tokens(query))];
  if (!q.length) return [];
  const pool = kinds?.length ? entities.filter(e => kinds.includes(e.kind)) : entities;
  const docs = pool.map(e => ({ e, set: new Set([...tokens(`${e.id} ${e.title} ${e.text ?? ''}`), ...(e.dates ?? []).flatMap(d => tokens(d))]) }));
  const df = new Map();
  for (const t of q) df.set(t, docs.filter(d => expand(t).some(x => d.set.has(x))).length);
  const n = Math.max(docs.length, 1);
  const idf = t => Math.log(1 + n / (1 + (df.get(t) ?? 0)));
  const out = [];
  for (const d of docs) {
    let score = 0; const matched = [];
    for (const t of q) if (expand(t).some(x => d.set.has(x))) { score += idf(t); matched.push(t); }
    const idTok = tokens(d.e.id)[0];
    if (idTok && q.includes(idTok)) score += 10;
    if (score > 0) out.push({ id: d.e.id, kind: d.e.kind, title: d.e.title, score: Math.round(score * 100) / 100, matched, coverage: Math.round((matched.length / q.length) * 100) / 100 });
  }
  out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return out.slice(0, limit);
}
