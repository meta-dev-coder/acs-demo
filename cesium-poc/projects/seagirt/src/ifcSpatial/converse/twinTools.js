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
 *   supplyPath(id), clear()}, reports: {has(id), create(request), get(id), email(id, change)} (digests; never a send),
 *   typedByUser(text) → whether the user typed it in this conversation,
 *   electrical: the load analysis (electrical/loadAnalysis.js) with base() → the running simulation's scenario or null,
 *   analyses: {save({tool, params, result}) → id, has(id)} (the analyses of this conversation)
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


/**
 * An electrical analysis by name, from its inputs: the one mapping the tools and the cards' recalculation share.
 * `e` is the load analysis with base() (the running simulation's scenario, or null).
 */
export const ELECTRICAL = Object.freeze({
  capacity: (e, p) => e.capacity(p.assetId, { scenario: e.base(), pf: p.powerFactor ?? null }),
  overload: (e, p) => e.overload(p.assetId, { load: p.load, pf: p.powerFactor ?? null, limit: p.documentedLimit ?? null, scenario: e.base() }),
  transfer: (e, p) => (p.toId && !p.oneDirection ? e.transferBetween(p.fromId, p.toId, { scenario: p.scenario ?? 'BOTH_OPERATIONAL', base: e.base() })
    : e.transfer(p.fromId, p.toId ?? null, { scenario: p.scenario ?? 'BOTH_OPERATIONAL', base: e.base() })),
  backup: (e, p) => e.backup(p.assetId, { base: e.base() }),
  simulation: (e, p) => e.simulate(p.fromId, p.toId ?? null, p.routeId, { scenario: p.scenario ?? 'BOTH_OPERATIONAL', base: e.base(), sourceLoad: p.sourceLoad ?? null, pf: p.powerFactor ?? null }),
  comparison: (e, p) => e.compare(p.fromId, p.toId ?? null, { scenario: p.scenario ?? 'BOTH_OPERATIONAL', base: e.base(), sourceLoad: p.sourceLoad ?? null, pf: p.powerFactor ?? null, sortBy: p.sortBy ?? 'violations' }),
});
export const runElectrical = (e, tool, params) => ELECTRICAL[tool](e, params);

/** Long id lists cut to 40 for Claude (the full lists stay in the saved analysis the card is drawn from). */
function compact(x, depth = 0) {
  if (Array.isArray(x)) {
    const list = x.length > 40 && x.every(v => typeof v === 'string') ? [...x.slice(0, 40), `… ${x.length - 40} more`] : x;
    return list.map(v => compact(v, depth + 1));
  }
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'path' || depth < 3).map(([k, v]) => [k, compact(v, depth + 1)]));
  return typeof x === 'number' && !Number.isInteger(x) ? Math.round(x * 1000) / 1000 : x;
}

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


  /**
   * Run an electrical analysis, keep it with the conversation (its card is drawn from it, and follow-ups can change
   * its inputs), and give Claude a compact copy with its analysisId. Engine errors become tool errors.
   */
  function electrical(tool, params) {
    if (!ctx.electrical) throw new ToolError('UNSUPPORTED', 'Electrical analysis is not available on this screen.');
    let result;
    try { result = runElectrical(ctx.electrical, tool, params); } catch (error) { throw new ToolError('ANALYSIS_FAILED', String(error?.message ?? error)); }
    const analysisId = ctx.analyses?.save({ tool, params, result }) ?? null;
    return { analysisId, ...compact(result), dataSource: 'IFC model (ratings, recorded capacity, model-recorded demand, normal switch states, connectivity) and the reported status; no live measurements' };
  }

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

    find_nearby({ assetId = null, radiusM = 150, types = [], limit = 30 }) {
      const pos = a => (Number.isFinite(a?.location?.longitude) && Number.isFinite(a?.location?.latitude) ? [a.location.longitude, a.location.latitude] : null);
      let from, label, exclude;
      if (assetId) {
        const a = need(assetId);
        from = pos(a);
        if (!from) throw new ToolError('NO_POSITION', `${assetId} has no position in the model.`);
        label = assetId; exclude = new Set([assetId]);
      } else {
        const area = ctx.area();
        if (!area) throw new ToolError('NO_AREA', 'Name an asset to measure from, or select an area on the map.');
        const pts = [...area.inside].map(id => pos(network.assets.get(id))).filter(Boolean);
        if (!pts.length) throw new ToolError('NO_POSITION', 'The selected area holds no positioned assets.');
        from = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
        label = `the centre of ${area.label}`; exclude = new Set();
      }
      const R = 6371008.8, rad = Math.PI / 180;
      const dist = ([lon, lat]) => {
        const dLat = (lat - from[1]) * rad, dLon = (lon - from[0]) * rad;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(from[1] * rad) * Math.cos(lat * rad) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
      };
      const want = new Set(types.map(t => t.toUpperCase()));
      // Cables and other routed elements have no single position: left out.
      const list = [...network.assets.values()].filter(a => !exclude.has(a.id) && (!want.size || want.has(a.assetType)) && !(a.route?.length >= 2))
        .map(a => ({ a, p: pos(a) })).filter(x => x.p).map(x => ({ a: x.a, d: dist(x.p) })).filter(x => x.d <= radiusM).sort((x, y) => x.d - y.d);
      return { from: label, radiusM, total: list.length, items: list.slice(0, limit).map(x => ({ ...brief(x.a), distanceM: Math.round(x.d), ...(x.a.illustrative ? { positionIllustrative: true } : {}) })),
        ...(list.length > limit ? { more: list.length - limit } : {}),
        notes: ['Straight-line distance between model positions; nearness says nothing about electrical connection.'],
        source: 'IFC model positions' };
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

    simulate_outage({ assetIds }) {
      const ids = [...new Set(assetIds)];
      if (!ids.length) throw new ToolError('NO_ASSETS', 'Name at least one asset.');
      ids.forEach(need);
      const w = ctx.whatIf(ids);
      const list = xs => xs.slice(0, 60);
      return { failed: ids, simulated: true, losesSupply: list(w.lost.filter(id => !ids.includes(id))), consumersLoseSupply: list(w.consumersLost), stillSuppliedOverAnotherRoute: list(w.rerouted),
        uncertain: list(w.uncertain ?? []), restoreBySwitching: w.options.slice(0, 6).map(o => ({ close: o.switchId, restores: o.restored, restoresKw: Math.round(o.restoredKw) || null,
          overloads: o.overloads.map(i => i.id ?? i), capacityNotModelled: o.unmodelled ?? [] })),
        notes: ['A what-if on the model; the map and the reported status are unchanged.', 'Modeled connectivity under normal switch states; restoring by switching needs engineering approval.'],
        source: 'IFC connectivity and normal switch states (outage engine)' };
    },

    find_alternate_supply({ failedId, targetId = null, candidateId = null }) {
      need(failedId); if (targetId) need(targetId); if (candidateId) need(candidateId);
      const alt = ctx.alternate(failedId, targetId, candidateId);
      const opt = o => ({ close: o.switchId, restores: o.restored, restoresKw: Math.round(o.restoredKw) || null, overloads: o.overloads.map(i => i.id ?? i), capacityNotModelled: o.unmodelled ?? [] });
      return { failedId, consumersLoseSupply: alt.lost.slice(0, 60), stillSuppliedOverAnotherRoute: alt.rerouted.slice(0, 60), restoreBySwitching: alt.options.slice(0, 6).map(opt),
        ...(alt.target ? { target: { id: alt.target.id, keepsPower: ['live', 'backup'].includes(alt.target.state), routeThen: alt.target.path, restoredByClosing: alt.target.restoredBy } } : {}),
        ...(candidateId ? { viaCandidate: alt.viaCandidate.slice(0, 6).map(opt) } : {}),
        notes: ['Modeled connectivity only: switching, protection settings and capacity need engineering approval.'],
        source: 'IFC connectivity, normal switch states and the capacity/demand recorded in the model' };
    },

    async analyse_asset_documents({ assetId, focus = 'INSPECTION_HISTORY' }) {
      need(assetId);
      if (!ctx.docs) throw new ToolError('UNSUPPORTED', 'Document analysis is not available on this screen.');
      return ctx.docs.digest(assetId, focus);
    },

    async find_recurring_inspection_issues() {
      if (!ctx.docs) throw new ToolError('UNSUPPORTED', 'Document analysis is not available on this screen.');
      return ctx.docs.fleetDigest();
    },

    async compare_model_versions({ base = null, target = null, statuses = [] }) {
      if (!ctx.versions) throw new ToolError('UNSUPPORTED', 'Version comparison is not available on this screen.');
      return ctx.versions.compareDigest({ base, target, statuses });
    },

    /**
     * A report from the twin's report engine (ctx.reports, networkTwin.js), for assets chosen here. The job runs on
     * the server; this waits a while for it and returns its digest (a running one keeps going under the answer).
     */
    async create_report(args) {
      if (!ctx.reports) throw new ToolError('UNSUPPORTED', 'Reports are not available on this screen.');
      const { kind, request, assetIds = [], collectionId = null, types = [], statuses = [], scope = 'terminal', outputs = ['PDF', 'XLSX'], emailDraft = false } = args;
      // A report of an electrical analysis: the analysis decides the assets; its figures are not recalculated.
      if (kind === 'ELECTRICAL') {
        if (!args.analysisId || !ctx.analyses?.has(args.analysisId)) throw new ToolError('UNKNOWN_ANALYSIS', `Name an electrical analysis of this conversation (analysisId)${args.analysisId ? `: there is no ${args.analysisId}` : ''}.`);
        return ctx.reports.create({ kind, request, analysisId: args.analysisId, ids: [], statuses: [], scope: 'terminal', outputs: { pdf: outputs.includes('PDF'), xlsx: outputs.includes('XLSX'), email: Boolean(emailDraft) },
          recipientGroup: args.recipientGroup ?? null, filters: {}, options: {}, revisionOf: args.revisionOf ?? null });
      }
      let ids;
      if (assetIds.length) {
        const unknown = assetIds.filter(id => !has(id));
        if (unknown.length) throw new ToolError('UNKNOWN_ASSET', `${unknown.slice(0, 5).join(', ')} ${unknown.length === 1 ? 'is not an asset' : 'are not assets'} in the loaded model.`);
        ids = [...new Set(assetIds)];
      } else if (collectionId) {
        ids = ctx.collection?.(collectionId);
        if (!ids) throw new ToolError('UNKNOWN_COLLECTION', `There is no collection ${collectionId} in this conversation.`);
      } else if (types.length || statuses.length) {
        const want = new Set(types.map(t => t.toUpperCase()));
        ids = inScope(scope).ids.filter(id => {
          const a = network.assets.get(id), st = ctx.statusOf(id);
          return a && (!want.size || want.has(a.assetType)) && (!statuses.length || (statuses.includes(st?.status) && st?.monitored !== false));
        });
      } else throw new ToolError('NO_ASSETS', 'Say which assets the report covers: assetIds, a collectionId, or types and statuses.');
      if (!ids.length) throw new ToolError('NO_ASSETS', 'No assets match, so there is nothing to report.');
      if (ids.length > 200) throw new ToolError('TOO_MANY', `${ids.length} assets match; a report covers at most 200. Narrow it by type, status or area.`);
      if (args.revisionOf && !ctx.reports.has(args.revisionOf)) throw new ToolError('UNKNOWN_REPORT', `There is no report ${args.revisionOf} in this conversation.`);
      return ctx.reports.create({ kind, request, ids, statuses, scope, outputs: { pdf: outputs.includes('PDF'), xlsx: outputs.includes('XLSX'), email: Boolean(emailDraft) },
        recipientGroup: args.recipientGroup ?? null, filters: { condition: args.onlyPoorCondition ? 'POOR' : null, excludeNoRecords: Boolean(args.excludeNoRecords), recurring: Boolean(args.recurringOnly), status: statuses.length === 1 ? statuses[0] : null },
        options: { includeSpecs: Boolean(args.includeSpecs), historyDepth: args.historyDepth ?? null, dueWithinDays: args.dueWithinDays ?? null }, revisionOf: args.revisionOf ?? null });
    },

    async get_report({ reportId }) {
      if (!ctx.reports) throw new ToolError('UNSUPPORTED', 'Reports are not available on this screen.');
      if (!ctx.reports.has(reportId)) throw new ToolError('UNKNOWN_REPORT', `There is no report ${reportId} in this conversation.`);
      return ctx.reports.get(reportId);
    },

    /** The draft only: it is never sent from here; addresses must be ones the user typed. */
    async draft_email({ reportId, recipientGroup, style, attach, addresses = [], rewrite = false }) {
      if (!ctx.reports) throw new ToolError('UNSUPPORTED', 'Email drafts are not available on this screen.');
      if (!ctx.reports.has(reportId)) throw new ToolError('UNKNOWN_REPORT', `There is no report ${reportId} in this conversation.`);
      const bad = addresses.filter(x => !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(x));
      if (bad.length) throw new ToolError('INVALID_ADDRESS', `${bad.join(', ')} is not an email address.`);
      const untyped = addresses.filter(x => !ctx.typedByUser?.(x));
      if (untyped.length) throw new ToolError('ADDRESS_NOT_GIVEN', `${untyped.join(', ')} was not typed by the user. Use only addresses the user gave; otherwise leave the To line for them.`);
      return ctx.reports.email(reportId, { recipientGroup, style, attach, addresses, rewrite });
    },

    // ---- electrical intelligence (src/ifcSpatial/electrical/loadAnalysis.js): every number from the engine ----
    get_transformer_capacity({ assetId, powerFactor = null }) {
      need(assetId);
      return electrical('capacity', { assetId, powerFactor });
    },
    assess_overload({ assetId, load, powerFactor = null, documentedLimit = null }) {
      need(assetId);
      return electrical('overload', { assetId, load, powerFactor, documentedLimit });
    },
    analyse_load_transfer({ fromId, toId = null, scenario = 'BOTH_OPERATIONAL', oneDirection = false }) {
      need(fromId); if (toId) need(toId);
      if (toId === fromId) throw new ToolError('SAME_ASSET', 'Name two different sources.');
      return electrical('transfer', { fromId, toId, scenario, oneDirection });
    },
    analyse_backup_supply({ assetId }) {
      need(assetId);
      return electrical('backup', { assetId });
    },
    simulate_load_transfer({ fromId, toId = null, routeId, scenario = 'BOTH_OPERATIONAL', sourceLoad = null, powerFactor = null }) {
      need(fromId); if (toId) need(toId); need(routeId);
      return electrical('simulation', { fromId, toId, routeId, scenario, sourceLoad, powerFactor });
    },
    compare_transfer_options({ fromId, toId = null, scenario = 'BOTH_OPERATIONAL', sourceLoad = null, powerFactor = null, sortBy = 'violations' }) {
      need(fromId); if (toId) need(toId);
      return electrical('comparison', { fromId, toId, scenario, sourceLoad, powerFactor, sortBy });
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
      const reportId = input.reportId && ctx.reports?.has(input.reportId) ? input.reportId : null;
      const analysisId = input.analysisId && ctx.analyses?.has(input.analysisId) ? input.analysisId : null;
      return { ok: true, value: { ...input, reportId, analysisId, assetIds: [...new Set(ids)], droppedIds: (input.assetIds ?? []).filter(id => !has(id)) } };
    }
    if (name === 'use_twin_feature') return { ok: true, value: { ...input, question: input.question.trim() } };
    const options = (input.options ?? []).filter(o => !o.assetId || has(o.assetId));
    return { ok: true, value: { ...input, options } };
  }

  return { run, checkFinal, names: Object.keys(handlers) };
}
