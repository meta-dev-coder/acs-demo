/**
 * The tools Claude calls in a Seagirt conversation, run in the page over the existing engines (the network
 * twin's electrical graph, status, Select Area, facilities and map). Each handler returns plain facts with
 * where they come from; none returns HTML, none writes project data. Arguments are validated against the
 * shared specs (toolSpecs.js) before a handler runs, and every asset id is checked against the loaded model.
 *
 * `ctx` is what the network twin hands over (networkTwin.js builds it):
 *   network, statusOf(id), summary(), alerts(), zoneOf(asset), area() → {label, inside:Set, unknown:[]}|null,
 *   supplyOf(id), relationship(fromId, toId), downstream(id, types), facilities() → {facilities, substations},
 *   documentsOf(id) → [{title,...}]|null, typeLabel(type, n), map: {highlight(ids,label), focus(id), frame(ids),
 *   supplyPath(id), clear()}
 */
import { FINAL_TOOLS, specOf, validateArgs } from './toolSpecs.js';

export class ToolError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** One edit apart (insert, delete, replace, or a swap), for typed names: "tranformer", "crain". */
function near1(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i += 1; else if (b.length > a.length) j += 1;
    else if (a[i + 1] === b[j] && a[i] === b[j + 1]) { i += 2; j += 2; } else { i += 1; j += 1; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

export function createTwinTools(ctx) {
  const { network } = ctx;
  const has = id => network.assets.has(id);
  const need = id => { if (!has(id)) throw new ToolError('UNKNOWN_ASSET', `${id} is not an asset in the loaded model.`); return network.assets.get(id); };
  const brief = a => {
    const s = ctx.statusOf(a.id);
    return { id: a.id, name: a.name, type: a.assetType, status: s?.monitored === false ? 'NOT_MONITORED' : s?.status ?? 'UNKNOWN', zone: ctx.zoneOf(a) ?? null };
  };
  const inScope = scope => {
    const area = ctx.area();
    if (scope === 'selected_area') {
      if (!area) throw new ToolError('NO_AREA', 'No area is selected on the map.');
      return { ids: [...area.inside], label: area.label };
    }
    return { ids: [...network.assets.keys()], label: 'Entire terminal' };
  };
  /** Words in `text` against ids and names: exact id, id prefix, name words (typos tolerated), "crane five" → 05. */
  const matches = (a, text) => {
    const q = norm(text);
    if (!q) return true;
    const id = norm(a.id), name = norm(a.name);
    if (id === q || id.replace(/ /g, '') === q.replace(/ /g, '')) return true;
    const words = q.split(' ').map(w => (NUMBER_WORDS[w] ? String(NUMBER_WORDS[w]) : w));
    const hay = `${id} ${name}`.split(' ');
    return words.every(w => hay.some(h => h === w || h.replace(/^0+/, '') === w.replace(/^0+/, '') || (w.length >= 4 && (h.startsWith(w) || near1(h, w) || near1(h, w.replace(/s$/, ''))))));
  };

  const handlers = {
    find_assets({ text = '', types = [], statuses = [], scope = 'terminal', collectionId = null, limit = 25 }) {
      let { ids, label } = inScope(scope);
      if (collectionId) {
        const members = ctx.collection?.(collectionId);
        if (!members) throw new ToolError('UNKNOWN_COLLECTION', `There is no collection ${collectionId} in this conversation.`);
        const set = new Set(members);
        ids = ids.filter(id => set.has(id));
        label = `${label}, collection ${collectionId}`;
      }
      const wantTypes = new Set(types.map(t => t.toUpperCase()));
      const unknownTypes = [...wantTypes].filter(t => ![...network.assets.values()].some(a => a.assetType === t));
      let list = ids.map(id => network.assets.get(id)).filter(Boolean)
        .filter(a => !wantTypes.size || wantTypes.has(a.assetType))
        .filter(a => matches(a, text));
      if (statuses.length) list = list.filter(a => statuses.includes(ctx.statusOf(a.id)?.status) && ctx.statusOf(a.id)?.monitored !== false);
      return { scope: label, total: list.length, items: list.slice(0, limit).map(brief), ...(list.length > limit ? { more: list.length - limit } : {}),
        ...(unknownTypes.length ? { note: `The model has no assets of type ${unknownTypes.join(', ')}.` } : {}),
        source: 'IFC model inventory and the status recorded in it (SuperDNA_AssetStatus) with its connectivity; no live SCADA feed' };
    },

    get_overview({ scope = 'terminal' }) {
      const { ids, label } = inScope(scope);
      const byType = {}, byStatus = { POWERED: 0, DEGRADED: 0, NO_POWER: 0, OFFLINE: 0, UNKNOWN: 0 };
      let notMonitored = 0;
      for (const id of ids) {
        const a = network.assets.get(id); if (!a) continue;
        byType[a.assetType] = (byType[a.assetType] ?? 0) + 1;
        const s = ctx.statusOf(id);
        if (s?.monitored === false) notMonitored += 1; else byStatus[s?.status ?? 'UNKNOWN'] += 1;
      }
      const set = new Set(ids);
      const alerts = ctx.alerts().filter(a => set.has(a.id)).slice(0, 30).map(a => ({ id: a.id, status: a.status, source: a.source ?? null }));
      const f = ctx.facilities();
      const area = ctx.area();
      return { scope: label, assets: ids.length, byType, operationalStatus: byStatus, notMonitored, alerts,
        substations: f.substations.map(x => ({ id: x.id, name: x.name, kind: x.kind, equipment: x.equipment.map(e => e.networkId).filter(Boolean) })),
        facilities: f.facilities.filter(x => !x.substation).map(x => ({ id: x.id, name: x.name, kind: x.kind })),
        ...(area ? { selectedArea: { label: area.label, assets: area.inside.size, unknownLocation: area.unknown?.length ?? 0 } } : { selectedArea: null }),
        notes: ['Substations are the facilities the IFC groups as substations (IfcRelAggregates); RING MAIN UNITs are typed SUBSTATION in the network.',
          'Status cables and structures have no status of their own (notMonitored).'],
        source: 'IFC model and its recorded status; not live telemetry' };
    },

    get_asset({ assetId }) {
      const a = need(assetId);
      const s = ctx.statusOf(a.id);
      const conn = [...(network.in.get(a.id) ?? []).map(e => ({ id: e.fromAssetId, side: 'from' })), ...(network.out.get(a.id) ?? []).map(e => ({ id: e.toAssetId, side: 'to' }))];
      const docs = ctx.documentsOf(a.id);
      const props = Object.fromEntries(Object.entries({ voltage: a.voltageLevel, rating: a.ratingText, demandKw: a.demandKw, capacityKw: a.capacityKw, circuit: a.circuit,
        critical: a.critical || null, normalState: a.normalState, standby: a.standby || null, routeLengthM: a.routeLengthM, reeferPlugs: a.reeferPlugs }).filter(([, v]) => v != null && v !== ''));
      return { ...brief(a), ifcClass: a.ifcClass, networkRole: a.networkRole, description: a.description,
        status: { value: s?.monitored === false ? 'NOT_MONITORED' : s?.status ?? 'UNKNOWN', source: s?.source ?? null, recorded: a.statusDate ?? null, flag: a.statusFlag ?? null },
        location: Number.isFinite(a.location?.longitude) ? { lon: +a.location.longitude.toFixed(6), lat: +a.location.latitude.toFixed(6) } : null,
        properties: props, connections: conn.slice(0, 20),
        documents: docs ? docs.slice(0, 12).map(d => ({ title: d.title ?? d.fileName ?? d.name, type: d.docType ?? d.type ?? null, date: d.date ?? null })) : 'not loaded',
        illustrative: a.illustrative || undefined,
        source: 'IFC model (properties, port connections, SuperDNA_AssetStatus) and ACC document links' };
    },

    trace_supply({ assetId }) {
      need(assetId);
      const sup = ctx.supplyOf(assetId);
      if (!sup?.primary) return { assetId, found: false, note: 'The model has no supply route to this asset.', source: 'IFC port connections' };
      return { assetId, found: true, verification: sup.verification,
        chain: sup.logical.filter(x => x.kind !== 'circuit').map(x => x.id),
        physicalRoute: sup.primary.path, connectionsWithoutDirection: sup.primary.inferred ?? 0, connections: sup.primary.hops?.length ?? null,
        alternatives: sup.alternatives.map(r => ({ via: r.path?.slice(1, -1) ?? [], needsClosing: r.needsClosing ?? [] })),
        source: 'IFC port connections and their flow direction; normal switch states' };
    },

    check_supply_relationship({ fromId, toId }) {
      need(fromId); need(toId);
      const rel = ctx.relationship(fromId, toId);
      const d = rel.directionalSupply ?? {};
      return { fromId, toId, classification: rel.classification, physicallyConnected: Boolean(rel.physicalConnectivity?.connected),
        physicalPath: rel.physicalConnectivity?.path ?? [], modeledPath: rel.modeledPath ?? [],
        onNormalSupplyRoute: d.onNormalRoute ?? null, onlyWhenClosing: d.onlyWhenClosing ?? [], directionStatedInIfc: d.directionStated ?? null,
        connectionsWithoutDirection: d.inferredConnections ?? null, reverse: d.reverse ?? null, missingEvidence: rel.missingEvidence ?? [],
        source: 'IFC port connections (connections typed SOURCEANDSINK carry no direction)' };
    },

    get_downstream({ assetId, types = [] }) {
      need(assetId);
      const ids = ctx.downstream(assetId).filter(id => id !== assetId);
      const want = new Set(types.map(t => t.toUpperCase()));
      const list = ids.map(id => network.assets.get(id)).filter(a => a && (!want.size || want.has(a.assetType)));
      return { assetId, total: list.length, items: list.slice(0, 60).map(brief), ...(list.length > 60 ? { more: list.length - 60 } : {}),
        source: 'IFC port connections, normal switch states' };
    },

    show_on_map({ action, assetIds = [], label = '' }) {
      const ids = assetIds.filter(has);
      const dropped = assetIds.filter(id => !has(id));
      if (action !== 'clear' && !ids.length) throw new ToolError('NO_ASSETS', 'None of these ids is an asset in the model.');
      if (action === 'highlight') ctx.map.highlight(ids, label);
      else if (action === 'focus') ctx.map.focus(ids[0]);
      else if (action === 'frame') ctx.map.frame(ids);
      else if (action === 'supply_path') ctx.map.supplyPath(ids[0]);
      else ctx.map.clear();
      return { done: action, assets: ids.length, ...(dropped.length ? { ignored: dropped } : {}) };
    },
  };

  /**
   * Run one tool call: validate, run with a time limit, and say what happened. Never throws.
   * @returns {Promise<{ok: boolean, result?: object, error?: {code, message}}>}
   */
  async function run(name, input) {
    const spec = specOf(name);
    if (!spec || FINAL_TOOLS.has(name) || !handlers[name]) return { ok: false, error: { code: 'UNKNOWN_TOOL', message: `No tool ${name}.` } };
    const problems = validateArgs(spec.input_schema, input ?? {});
    if (problems.length) return { ok: false, error: { code: 'INVALID_ARGUMENTS', message: problems.slice(0, 4).join('; ') } };
    let timer;
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => handlers[name](input ?? {})),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new ToolError('TIMEOUT', `${name} took longer than ${spec.timeoutMs} ms.`)), spec.timeoutMs); }),
      ]);
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: { code: error?.code ?? 'FAILED', message: String(error?.message ?? error).slice(0, 300) } };
    } finally { clearTimeout(timer); }
  }

  /** The final tool's input, checked: known asset ids only, the rest dropped and reported. */
  function checkFinal(name, input) {
    const spec = specOf(name);
    const problems = validateArgs(spec.input_schema, input ?? {});
    if (problems.length) return { ok: false, problems };
    if (name === 'give_answer') {
      const ids = (input.assetIds ?? []).filter(has);
      return { ok: true, value: { ...input, assetIds: [...new Set(ids)], droppedIds: (input.assetIds ?? []).filter(id => !has(id)) } };
    }
    if (name === 'use_twin_feature') return { ok: true, value: { ...input, question: input.question.trim() } };
    const options = (input.options ?? []).filter(o => !o.assetId || has(o.assetId));
    return { ok: true, value: { ...input, options } };
  }

  return { run, checkFinal, names: Object.keys(handlers) };
}
