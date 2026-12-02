/**
 * Electrical intelligence for Seagirt's Ask the Twin: transformer capacity, connected load, overload scenarios,
 * load transfer between sources (preventive, planned, emergency), backup supply and transfer simulation.
 * Deterministic: every number comes from the IFC model (ratings, recorded capacity, modelled demand, normal
 * switch states, connectivity), from the reported status, or from an input the user gave; each says which.
 *
 * Built over the existing engines, never beside them: connectivity and energization are the network twin's
 * (`networkState`, with reported no-power equipment taken into account), supply paths are electricalGraph's.
 *
 * What the model does not hold, and this module never invents: measured load, power factor, reactive power,
 * feeder and switch ratings, protection settings, thermal characteristics, switching sequences. Where an answer
 * needs one of them, the result says so (or uses a value the user supplied, labelled as theirs).
 *
 * Units: power is carried in W (active) and VA (apparent). kW demand is compared only with kW capacity; MVA
 * ratings only with apparent power, which needs a power factor (S = P / PF) or P and Q (S = √(P² + Q²)).
 */
import { CONSUMER_TYPES, SWITCH, SWITCHING_TYPES, traceSupplyPath, baselineScenario } from '../../seagirt/electricalGraph.js';

// ---- units and values with provenance ----

const FACTOR = { w: 1, kw: 1e3, mw: 1e6, va: 1, kva: 1e3, mva: 1e6, var: 1, kvar: 1e3, mvar: 1e6 };
const APPARENT = new Set(['va', 'kva', 'mva']);
const ACTIVE = new Set(['w', 'kw', 'mw']);

/** A power value in base units: {w} for W/kW/MW, {va} for VA/kVA/MVA. Throws on an unknown unit. */
export function toBase(value, unit) {
  const u = String(unit ?? '').trim().toLowerCase();
  if (!(u in FACTOR) || !Number.isFinite(Number(value))) throw new RangeError(`Not a power value: ${value} ${unit}`);
  const v = Number(value) * FACTOR[u];
  return APPARENT.has(u) ? { va: v } : ACTIVE.has(u) ? { w: v } : { var: v };
}
/** 12000000 VA → "12 MVA"; 6948000 W → "6.95 MW"; 936000 W → "936 kW". */
export function fmtPower(base, kind = 'w') {
  if (!Number.isFinite(base)) return null;
  const unit = kind === 'va' ? 'VA' : kind === 'var' ? 'var' : 'W';
  const abs = Math.abs(base);
  const [div, pre] = abs >= 1e6 ? [1e6, 'M'] : abs >= 1e3 ? [1e3, 'k'] : [1, ''];
  const n = base / div;
  const digits = Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2;
  return `${Number(n.toFixed(digits))} ${pre}${unit}`;
}

/**
 * Apparent power from what is known: S = √(P² + Q²) with active and reactive power, or S = P / PF with a valid
 * power factor (0 < PF ≤ 1). Null when neither is available: a power factor of 1 is never assumed.
 */
export function apparentPower({ w = null, varr = null, pf = null } = {}) {
  if (Number.isFinite(w) && Number.isFinite(varr)) return { va: Math.sqrt(w * w + varr * varr), method: 'S = √(P² + Q²)' };
  if (Number.isFinite(w) && validPf(pf)) return { va: w / pf, method: `S = P / PF (PF ${pf})` };
  return null;
}
export const validPf = pf => Number.isFinite(pf) && pf > 0 && pf <= 1;
/** The power factors a sensitivity shows when none is known. Labelled as assumptions wherever they are used. */
export const PF_SENSITIVITY = Object.freeze([0.85, 0.9, 0.95]);

/** A value and where it comes from: measured, documented, model (IFC property), derived, user (an input), simulated, unavailable. */
const val = (value, unit, kind, source, extra = {}) => ({ value, unit, kind, source, ...extra });
const unavailable = (what, why) => ({ value: null, unit: null, kind: 'unavailable', source: null, what, why });

/**
 * "34.5/13.8 kV, 12 MVA", "13.8 kV/480 V, 1500 kVA", "400 kW": voltages and the rated power, each in base units.
 * Null fields when the text does not state them.
 */
export function parseRating(text) {
  const t = String(text ?? '');
  const out = { primaryV: null, secondaryV: null, apparentVA: null, activeW: null };
  const pw = /(\d+(?:\.\d+)?)\s*(MVA|kVA|VA|MW|kW)\b/i.exec(t);
  if (pw) { const b = toBase(Number(pw[1]), pw[2]); if (b.va) out.apparentVA = b.va; else out.activeW = b.w; }
  // "34.5/13.8 kV" (one unit for both) or "13.8 kV/480 V".
  const pair = /(\d+(?:\.\d+)?)\s*(kV|V)?\s*\/\s*(\d+(?:\.\d+)?)\s*(kV|V)\b/i.exec(t);
  if (pair) {
    const u2 = pair[4].toLowerCase() === 'kv' ? 1e3 : 1;
    const u1 = pair[2] ? (pair[2].toLowerCase() === 'kv' ? 1e3 : 1) : u2;
    out.primaryV = Number(pair[1]) * u1; out.secondaryV = Number(pair[3]) * u2;
  }
  return out;
}
const fmtV = v => (Number.isFinite(v) ? (v >= 1000 ? `${Number((v / 1000).toFixed(2))} kV` : `${v} V`) : null);

// ---- the analysis over one network ----

export const TRANSFER_SCENARIO = Object.freeze({ BOTH_OPERATIONAL: 'BOTH_OPERATIONAL', PLANNED_OUTAGE: 'PLANNED_OUTAGE', FAILURE: 'FAILURE' });
export const ROUTE_STATUS = Object.freeze({
  WITHIN: 'WITHIN_MODELED_LIMITS', OVERLOAD: 'OVERLOAD', UNVERIFIED: 'CAPACITY_UNVERIFIED', NO_ROUTE: 'NO_VALID_ROUTE', VALIDATION: 'ENGINEERING_VALIDATION_REQUIRED',
});
const ALWAYS_UNVERIFIED = Object.freeze([
  'Switch and feeder ratings are not in the model.',
  'Protection settings and coordination are not in the model.',
  'Measured loading is not available: demand is the model-recorded demand of each consumer.',
]);
const LIVE = new Set(['live', 'backup']);

/**
 * @param {{network, networkState: (network, scenario) => {nodeState: Map}, statusOf?: (id) => {status, flag?, source?, monitored?}|null}} deps
 *   networkState is the network twin's (reported no-power equipment passes nothing on; reported consumers are dark).
 */
export function createLoadAnalysis({ network, networkState, statusOf = () => null }) {
  const asset = id => network.assets.get(id) ?? null;
  const isConsumer = a => CONSUMER_TYPES.has(a?.assetType);
  const kwOf = a => (Number.isFinite(a?.demandKw) ? a.demandKw : null);
  const state = sc => networkState(network, sc ?? null).nodeState;
  const pathOf = (id, sc) => traceSupplyPath(network, id, { scenario: sc ?? baselineScenario() }).path;
  /** The source a consumer is fed from in a scenario: the first asset on its path with a recorded kW capacity. */
  const capacitySourceOf = (id, sc) => pathOf(id, sc).find(x => Number.isFinite(asset(x)?.capacityKw)) ?? null;
  const merge = (base, change) => ({ ...(base ?? baselineScenario()), offline: [...new Set([...(base?.offline ?? []), ...(change.offline ?? [])])], switches: { ...(base?.switches ?? {}), ...(change.switches ?? {}) } });
  const reportedStatus = id => { const s = statusOf(id); return s ? { status: s.monitored === false ? 'NOT_MONITORED' : s.status ?? 'UNKNOWN', flag: s.flag ?? asset(id)?.statusFlag ?? null, source: s.source ?? null } : null; };

  /** Consumers whose supply path passes through `id` in a scenario (each once), with the live ones apart. */
  function consumersThrough(id, sc) {
    const st = state(sc);
    const all = [], live = [];
    for (const a of network.assets.values()) {
      if (!isConsumer(a) || !pathOf(a.id, sc).includes(id)) continue;
      all.push(a.id);
      if (LIVE.has(st.get(a.id))) live.push(a.id);
    }
    return { all, live };
  }
  /** The demand of a set of consumers (each once): total kW, coverage, by type. */
  function demandOf(ids) {
    const uniq = [...new Set(ids)];
    const known = uniq.filter(id => kwOf(asset(id)) !== null);
    const byType = {};
    for (const id of known) { const t = asset(id).assetType; byType[t] = (byType[t] ?? 0) + kwOf(asset(id)); }
    return { kw: known.reduce((s, id) => s + kwOf(asset(id)), 0), consumers: uniq.length, withDemand: known.length, missing: uniq.filter(id => kwOf(asset(id)) === null), byType };
  }
  /** Modelled demand (kW) per source with a recorded kW capacity, in a scenario. Each consumer once. */
  function loadsBySource(sc) {
    const st = state(sc);
    const out = new Map();
    for (const a of network.assets.values()) {
      if (!isConsumer(a) || !LIVE.has(st.get(a.id))) continue;
      const src = capacitySourceOf(a.id, sc);
      if (!src) continue;
      const x = out.get(src) ?? { id: src, capacityKw: asset(src).capacityKw, loadKw: 0, consumers: 0, missing: 0 };
      if (kwOf(a) === null) x.missing += 1; else x.loadKw += kwOf(a);
      x.consumers += 1;
      out.set(src, x);
    }
    return out;
  }

  /**
   * How much a transformer (or any source with a rating) can carry, and what it carries in the model.
   * @param {{scenario?, pf?: number}} o pf: the user's power factor (otherwise a labelled sensitivity)
   */
  function capacity(id, { scenario = null, pf = null } = {}) {
    const a = asset(id);
    if (!a) throw new RangeError(`${id} is not an asset in the model.`);
    const rating = parseRating(a.ratingText);
    const recordedW = Number.isFinite(a.capacityKw) ? a.capacityKw * 1e3 : null;
    const ratedVA = rating.apparentVA;
    const { all, live } = consumersThrough(id, scenario);
    const st = state(scenario);
    const dark = all.filter(x => !LIVE.has(st.get(x)));
    const d = demandOf(live);
    const loadW = d.kw * 1e3;
    const coverageOk = d.withDemand === d.consumers;
    const activeUtil = recordedW && d.consumers ? { pct: round1((loadW / recordedW) * 100), basis: 'Model-recorded demand (kW) against the recorded capacity (kW)', kind: 'derived', complete: coverageOk } : null;
    let apparentUtil = null;
    if (ratedVA && d.consumers) {
      if (validPf(pf)) apparentUtil = { kind: 'user', pf, pct: round1((loadW / pf / ratedVA) * 100), loadVA: loadW / pf, basis: `S = P / PF with your power factor ${pf}` };
      else apparentUtil = { kind: 'sensitivity', basis: 'The model records no power factor: apparent loading shown for assumed power factors', points: PF_SENSITIVITY.map(p => ({ pf: p, loadVA: loadW / p, pct: round1((loadW / p / ratedVA) * 100) })) };
    }
    const status = reportedStatus(id);
    return {
      kind: 'TRANSFORMER_CAPACITY', assetId: id, name: a.name ?? id, type: a.assetType, zone: a.zone ?? null,
      location: Number.isFinite(a.location?.longitude) ? { lon: a.location.longitude, lat: a.location.latitude } : null,
      reportedStatus: status,
      voltages: { primary: rating.primaryV ? val(rating.primaryV, 'V', 'model', 'Rating', { text: fmtV(rating.primaryV) }) : unavailable('Primary voltage', 'not in the rating'),
        secondary: rating.secondaryV ? val(rating.secondaryV, 'V', 'model', 'Rating', { text: fmtV(rating.secondaryV) }) : unavailable('Secondary voltage', 'not in the rating') },
      rated: ratedVA ? val(ratedVA, 'VA', 'model', 'SuperDNA_PowerNetwork.Rating', { text: fmtPower(ratedVA, 'va') }) : unavailable('Rated apparent power', 'no MVA/kVA rating in the model'),
      recordedCapacity: recordedW ? val(recordedW, 'W', 'model', 'SuperDNA_PowerNetwork.CapacitykW', { text: fmtPower(recordedW) }) : unavailable('Recorded active-power capacity', 'no CapacitykW in the model'),
      // The power factor at which the recorded kW capacity equals the MVA rating: a property of the two numbers, not a measurement.
      impliedPf: recordedW && ratedVA ? val(round3(recordedW / ratedVA), null, 'derived', 'recorded capacity ÷ rated apparent power') : null,
      measuredLoad: unavailable('Measured loading', 'no live measurement (SCADA) in the model'),
      demand: { ...val(loadW, 'W', 'model', 'SuperDNA_PowerNetwork.DemandkW of the consumers it supplies', { text: fmtPower(loadW) }), consumers: d.consumers, withDemand: d.withDemand, missing: d.missing,
        byType: Object.fromEntries(Object.entries(d.byType).map(([t, kw]) => [t, kw * 1e3])), ids: live, alreadyWithoutPower: dark },
      utilisation: { active: activeUtil, apparent: apparentUtil },
      headroom: recordedW && d.consumers ? val(recordedW - loadW, 'W', 'derived', 'recorded capacity − model-recorded demand', { text: fmtPower(recordedW - loadW) }) : null,
      notes: [
        'Demand is each consumer\'s model-recorded demand (DemandkW), not measured load; it is not a diversity-adjusted operating demand.',
        ...(rating.apparentVA && recordedW ? [`The rating (${fmtPower(ratedVA, 'va')}) is apparent power; the recorded capacity (${fmtPower(recordedW)}) is active power. They are not compared directly.`] : []),
        ...(d.missing.length ? [`${d.missing.length} supplied consumer${d.missing.length === 1 ? ' has' : 's have'} no recorded demand.`] : []),
        ...(dark.length ? [`${dark.length} consumer${dark.length === 1 ? '' : 's'} it normally supplies ${dark.length === 1 ? 'is' : 'are'} without power and not counted.`] : []),
      ],
    };
  }

  /**
   * A capacity scenario at a hypothetical load (never measured): utilisation, excess, margin, the reduction needed,
   * against the rating and, separately, a documented limit. Not a thermal simulation.
   * @param {{ratedVA: number, load: {value, unit}, pf?: number, limit?: {value, unit, source?}}} o
   */
  function overload(id, { load, pf = null, limit = null, scenario = null } = {}) {
    const a = asset(id);
    if (!a) throw new RangeError(`${id} is not an asset in the model.`);
    const ratedVA = parseRating(a.ratingText).apparentVA;
    const recordedW = Number.isFinite(a.capacityKw) ? a.capacityKw * 1e3 : null;
    const b = toBase(load.value, load.unit);
    // The scenario load as apparent power: given in VA, or from W with the user's power factor.
    let loadVA = b.va ?? null, conversion = null;
    if (loadVA === null && b.w !== undefined) {
      const s = apparentPower({ w: b.w, pf });
      if (s) { loadVA = s.va; conversion = s.method; }
    }
    const against = (capVA, label, kind, source) => (loadVA !== null && capVA ? assessLoad(loadVA, capVA, { label, kind, source }) : null);
    const limitVA = limit ? toBase(limit.value, limit.unit).va ?? null : null;
    const modelled = capacity(id, { scenario });
    return {
      kind: 'OVERLOAD_SIMULATION', assetId: id, name: a.name ?? id, scenarioLoad: val(load.value, load.unit, 'user', 'hypothetical scenario value', { text: `${load.value} ${load.unit}` }),
      loadVA: loadVA !== null ? val(loadVA, 'VA', loadVA === b.va ? 'user' : 'derived', conversion ?? 'as given', { text: fmtPower(loadVA, 'va') }) : unavailable('Scenario apparent power', 'a power factor is needed to convert the active-power value to MVA'),
      rated: ratedVA ? val(ratedVA, 'VA', 'model', 'SuperDNA_PowerNetwork.Rating', { text: fmtPower(ratedVA, 'va') }) : unavailable('Rated apparent power', 'no MVA/kVA rating in the model'),
      vsRating: against(ratedVA, 'nameplate rating', 'model', 'SuperDNA_PowerNetwork.Rating'),
      vsLimit: limitVA ? against(limitVA, 'documented operating limit', 'documented', limit.source ?? 'document') : null,
      // A kW scenario is also compared with the recorded kW capacity (like for like).
      vsRecordedCapacity: b.w !== undefined && recordedW ? assessLoad(b.w, recordedW, { label: 'recorded active-power capacity', kind: 'model', source: 'SuperDNA_PowerNetwork.CapacitykW', unit: 'W' }) : null,
      modelledDemand: modelled.demand.text ? { text: modelled.demand.text, kind: 'model', note: 'model-recorded demand today, for reference' } : null,
      risks: loadVA !== null && ratedVA && loadVA > ratedVA ? ['Increased thermal stress', 'Accelerated insulation ageing', 'Possible protective operation'] : [],
      notes: [
        'A capacity scenario assessment, not a validated thermal simulation: no trip threshold, temperature rise, time to failure or safe overload duration is predicted.',
        'Being within the nameplate rating does not by itself establish safe operation.',
        'The scenario load is hypothetical; the reported status and the map are unchanged.',
      ],
    };
  }

  /**
   * Transfer routes from one source's supply to another's: each normally-open device that, with the source
   * side isolated, would supply a group of its consumers from `toId` (or from any other source when toId is null).
   * The group is whole: the model has no device to move part of it.
   */
  function routesFrom(fromId, toId, base) {
    const isolated = merge(base, { offline: [fromId] });
    const st0 = state(base), st1 = state(isolated);
    const fed = consumersThrough(fromId, base).all;
    const lostNow = fed.filter(id => LIVE.has(st0.get(id)) && !LIVE.has(st1.get(id)));
    const routes = [];
    for (const d of network.assets.values()) {
      if (!SWITCHING_TYPES.has(d.assetType) || (isolated.offline ?? []).includes(d.id)) continue;
      if ((isolated.switches?.[d.id] ?? d.normalState ?? SWITCH.CLOSED) !== SWITCH.OPEN) continue;
      const next = merge(isolated, { switches: { [d.id]: SWITCH.CLOSED } });
      const st2 = state(next);
      const group = lostNow.filter(id => LIVE.has(st2.get(id)));
      if (!group.length) continue;
      // The receiving source of each restored consumer; a route may reach one receiver only.
      const receivers = new Set(group.map(id => capacitySourceOf(id, next)).filter(Boolean));
      const receiver = receivers.size === 1 ? [...receivers][0] : receivers.size ? [...receivers].join('+') : null;
      if (toId && receiver !== toId) continue;
      routes.push({ deviceId: d.id, device: d, next, group, receiver });
    }
    return { isolated, fed, lostNow, routes };
  }
  /** Both sides of a device and the source each is fed from today: closing it between two live, different sources parallels them. */
  function sidesOf(deviceId, sc) {
    const st = state(sc);
    const nb = [...new Set([...(network.in.get(deviceId) ?? []).map(e => e.fromAssetId), ...(network.out.get(deviceId) ?? []).map(e => e.toAssetId)])];
    return nb.map(id => ({ id, live: LIVE.has(st.get(id)), source: LIVE.has(st.get(id)) ? pathOf(id, sc).find(x => Number.isFinite(asset(x)?.capacityKw)) ?? pathOf(id, sc)[0] ?? null : null, voltage: asset(id)?.voltageLevel ?? null }));
  }
  /** Normally-closed switching devices between the source and a group (which could separate it): none means the whole source side moves. */
  function sectionalising(fromId, group, sc) {
    const out = new Set();
    for (const id of group) {
      const p = pathOf(id, sc);
      const i = p.indexOf(fromId);
      for (const x of p.slice(i + 1)) { const a = asset(x); if (SWITCHING_TYPES.has(a?.assetType) && (sc?.switches?.[x] ?? a.normalState ?? SWITCH.CLOSED) === SWITCH.CLOSED) out.add(x); }
    }
    return [...out];
  }

  /**
   * One direction of a load transfer: from `fromId`'s supply to `toId`'s (or any source), under a scenario:
   * BOTH_OPERATIONAL (preventive transfer or balancing; nothing has failed), PLANNED_OUTAGE (the source is
   * isolated on purpose), FAILURE (the source has failed: emergency restoration).
   */
  function transfer(fromId, toId = null, { scenario = TRANSFER_SCENARIO.BOTH_OPERATIONAL, base = null } = {}) {
    if (!asset(fromId)) throw new RangeError(`${fromId} is not an asset in the model.`);
    if (toId && !asset(toId)) throw new RangeError(`${toId} is not an asset in the model.`);
    const before = loadsBySource(base);
    const { isolated, fed, lostNow, routes } = routesFrom(fromId, toId, base);
    const st0 = state(base);
    const alreadyWithoutPower = fed.filter(id => !LIVE.has(st0.get(id)));
    const out = routes.map(r => {
      const d = demandOf(r.group);
      const after = loadsBySource(r.next);
      const recv = r.receiver && !r.receiver.includes('+') ? after.get(r.receiver) : null;
      const recvBefore = r.receiver ? before.get(r.receiver) : null;
      const overloads = [...after.values()].filter(i => i.loadKw > i.capacityKw).map(i => ({ id: i.id, loadW: i.loadKw * 1e3, capacityW: i.capacityKw * 1e3 }));
      const sides = sidesOf(r.deviceId, base);
      const liveSources = [...new Set(sides.filter(s => s.live && s.source).map(s => s.source))];
      const parallels = scenario === TRANSFER_SCENARIO.BOTH_OPERATIONAL && liveSources.length >= 2;
      const voltages = [...new Set(sides.map(s => s.voltage).filter(Boolean))];
      const flags = [];
      if (parallels) flags.push({ code: 'PARALLEL_OPERATION', text: `Closing ${r.deviceId} while both sides are energized would parallel ${liveSources.join(' and ')}; parallel operation is not verified in the model.` });
      const sect = sectionalising(fromId, r.group, base);
      if (scenario === TRANSFER_SCENARIO.BOTH_OPERATIONAL && !sect.length) flags.push({ code: 'GROUP_ISOLATION', text: `No normally-closed device in the model separates this group from ${fromId}: moving it means taking it off ${fromId}'s supply first, a switching sequence the model does not hold.` });
      if (voltages.length > 1) flags.push({ code: 'VOLTAGE', text: `The two sides of ${r.deviceId} are at different voltages (${voltages.join(', ')}).` });
      if (d.missing.length) flags.push({ code: 'DEMAND_MISSING', text: `${d.missing.length} consumer${d.missing.length === 1 ? ' has' : 's have'} no recorded demand.` });
      // Known demand above a capacity is an overload whatever is missing (a lower bound already exceeds it);
      // within limits is only established when every consumer on the receiving side has a recorded demand.
      if (recv?.missing) flags.push({ code: 'RECEIVER_DEMAND_MISSING', text: `${recv.missing} consumer${recv.missing === 1 ? '' : 's'} already on ${recv.id} ${recv.missing === 1 ? 'has' : 'have'} no recorded demand.` });
      const capacityKnown = Boolean(recv) && Number.isFinite(recv.capacityKw) && !d.missing.length && !recv.missing;
      const capacityStatus = overloads.length ? ROUTE_STATUS.OVERLOAD : !capacityKnown ? ROUTE_STATUS.UNVERIFIED : ROUTE_STATUS.WITHIN;
      const status = capacityStatus === ROUTE_STATUS.OVERLOAD ? ROUTE_STATUS.OVERLOAD : capacityStatus === ROUTE_STATUS.UNVERIFIED ? ROUTE_STATUS.UNVERIFIED
        : flags.some(f => ['PARALLEL_OPERATION', 'GROUP_ISOLATION', 'VOLTAGE'].includes(f.code)) ? ROUTE_STATUS.VALIDATION : ROUTE_STATUS.WITHIN;
      return {
        routeId: r.deviceId, device: { id: r.deviceId, type: r.device.assetType, normalState: r.device.normalState ?? null }, receiver: r.receiver,
        consumers: r.group, consumerCount: r.group.length, demand: val(d.kw * 1e3, 'W', 'model', 'DemandkW of the group', { text: fmtPower(d.kw * 1e3), coverage: { withDemand: d.withDemand, of: d.consumers } }),
        receiving: recv ? { id: recv.id, beforeW: (recvBefore?.loadKw ?? 0) * 1e3, afterW: recv.loadKw * 1e3, capacityW: recv.capacityKw * 1e3,
          afterPct: round1((recv.loadKw / recv.capacityKw) * 100), beforePct: recvBefore ? round1((recvBefore.loadKw / recvBefore.capacityKw) * 100) : 0 } : null,
        overloads, capacityStatus, status, flags, sectionalisingDevices: sect,
        path: [...new Set(r.group.flatMap(id => pathOf(id, r.next)).filter(x => !CONSUMER_TYPES.has(asset(x)?.assetType)))],
      };
    });
    const covered = new Set(out.flatMap(r => r.consumers));
    const sourceBefore = before.get(fromId) ?? null;
    return {
      kind: 'LOAD_TRANSFER_DIRECTION', from: fromId, to: toId, scenario,
      source: { id: fromId, reportedStatus: reportedStatus(fromId), loadW: sourceBefore ? sourceBefore.loadKw * 1e3 : null, capacityW: Number.isFinite(asset(fromId).capacityKw) ? asset(fromId).capacityKw * 1e3 : null },
      consumersSupplied: lostNow.length, alreadyWithoutPower,
      routes: out.sort((x, y) => statusRank(x.status) - statusRank(y.status) || y.consumerCount - x.consumerCount),
      notCoveredByAnyRoute: lostNow.filter(id => !covered.has(id)),
      unverified: ALWAYS_UNVERIFIED,
      notes: [scenario === TRANSFER_SCENARIO.BOTH_OPERATIONAL ? `Nothing has failed: ${fromId} stays in service; each route moves a whole group of its consumers.`
        : scenario === TRANSFER_SCENARIO.PLANNED_OUTAGE ? `${fromId} is isolated on purpose (a planned outage).` : `${fromId} has failed: emergency restoration.`,
      'Each route is evaluated alone; combinations of routes are not evaluated.'],
    };
  }

  /** "Can we switch load between A and B?": both directions, under one scenario, with the headline facts. */
  function transferBetween(aId, bId, { scenario = TRANSFER_SCENARIO.BOTH_OPERATIONAL, base = null } = {}) {
    const directions = [transfer(aId, bId, { scenario, base }), transfer(bId, aId, { scenario, base })];
    const routes = directions.flatMap(d => d.routes);
    const restrictions = [aId, bId].map(id => ({ id, status: reportedStatus(id) })).filter(x => x.status && !['POWERED', 'NOT_MONITORED', 'UNKNOWN'].includes(x.status.status));
    return {
      kind: 'LOAD_TRANSFER_ANALYSIS', between: [aId, bId], scenario, directions,
      connectivity: routes.length > 0,
      feasibilityEstablished: routes.some(r => r.status === ROUTE_STATUS.WITHIN) && !restrictions.length,
      validationRequired: routes.some(r => r.status !== ROUTE_STATUS.WITHIN) || scenario === TRANSFER_SCENARIO.BOTH_OPERATIONAL,
      restrictions,
      headline: !routes.length ? `The model has no transfer route between ${aId} and ${bId}.`
        : routes.some(r => r.status === ROUTE_STATUS.WITHIN) ? `Transfer routes exist between ${aId} and ${bId}; some are within modeled limits, none is a verified switching plan.`
          : `Transfer routes exist between ${aId} and ${bId}, but no transfer is verified as feasible: ${summaryOf(routes)}.`,
      unverified: ALWAYS_UNVERIFIED,
    };
  }

  /**
   * Restoration after a source fails: newly interrupted consumers, those already without power, and per route the
   * reconnectable ones, split by whether the route stays within modeled limits. Each route alone.
   */
  function restoration(fromId, { base = null } = {}) {
    const t = transfer(fromId, null, { scenario: TRANSFER_SCENARIO.FAILURE, base });
    const within = new Set(t.routes.filter(r => r.status === ROUTE_STATUS.WITHIN).flatMap(r => r.consumers));
    const any = new Set(t.routes.flatMap(r => r.consumers));
    const newly = consumersThrough(fromId, base).all.filter(id => !t.alreadyWithoutPower.includes(id));
    // Newly interrupted: supplied now, not supplied with the source out (rerouted ones are not interrupted).
    const st1 = state(merge(base, { offline: [fromId] }));
    const interrupted = newly.filter(id => !LIVE.has(st1.get(id)));
    const rerouted = newly.filter(id => LIVE.has(st1.get(id)));
    return {
      kind: 'RESTORATION', failed: fromId, routes: t.routes,
      newlyInterrupted: interrupted, alreadyWithoutPower: t.alreadyWithoutPower, stillSuppliedOverAnotherRoute: rerouted,
      segments: {
        restorableWithinLimits: interrupted.filter(id => within.has(id)),
        reconnectableNeedsValidation: interrupted.filter(id => any.has(id) && !within.has(id)),
        notReconnectable: interrupted.filter(id => !any.has(id)),
      },
      interruptedDemand: val(demandOf(interrupted).kw * 1e3, 'W', 'model', 'DemandkW', { text: fmtPower(demandOf(interrupted).kw * 1e3) }),
      notes: ['A consumer counts as restorable within limits when at least one route alone brings it back without exceeding a modeled capacity; routes are not combined.',
        'Potentially reconnectable is topology only: a route with an overload or an unverified capacity is not a restoration plan.'],
    };
  }

  /** "Do we have backup if X overloads?": A, move load away while X stays in service; B, restore after X fails. */
  function backup(id, { base = null } = {}) {
    const preventive = transfer(id, null, { scenario: TRANSFER_SCENARIO.BOTH_OPERATIONAL, base });
    const emergency = restoration(id, { base });
    const receivers = [...new Set(preventive.routes.map(r => r.receiver).filter(Boolean))];
    return {
      kind: 'BACKUP_SUPPLY_ANALYSIS', assetId: id, reportedStatus: reportedStatus(id),
      preventive: { receivers, routes: preventive.routes, withinLimits: preventive.routes.filter(r => r.capacityStatus === ROUTE_STATUS.WITHIN).map(r => r.routeId),
        blockers: [...new Set(preventive.routes.flatMap(r => r.flags.map(f => f.code)))], notes: preventive.notes },
      emergency,
      unverified: ALWAYS_UNVERIFIED,
    };
  }

  /**
   * A transfer simulated on one route: the source and receiving loading before and after, with the user's
   * hypothetical source loading when given (kW, or MVA with a power factor). Virtual only.
   */
  function simulate(fromId, toId, routeId, { scenario = TRANSFER_SCENARIO.BOTH_OPERATIONAL, base = null, sourceLoad = null, pf = null } = {}) {
    const t = transfer(fromId, toId, { scenario, base });
    const r = t.routes.find(x => x.routeId === routeId);
    if (!r) return { kind: 'LOAD_TRANSFER_SIMULATION', from: fromId, to: toId, routeId, valid: false, problem: `${routeId} is not a transfer route from ${fromId}${toId ? ` to ${toId}` : ''} in the model.`, routes: t.routes.map(x => x.routeId) };
    const cap = id => (Number.isFinite(asset(id)?.capacityKw) ? asset(id).capacityKw * 1e3 : null);
    // The source's loading before: the user's hypothetical value (converted to W with their PF when in VA), or the model's demand.
    let srcBeforeW = t.source.loadW, srcKind = 'model';
    if (sourceLoad) {
      const b = toBase(sourceLoad.value, sourceLoad.unit);
      if (b.w !== undefined) { srcBeforeW = b.w; srcKind = 'user'; }
      else if (validPf(pf)) { srcBeforeW = b.va * pf; srcKind = 'user'; }
      else return { kind: 'LOAD_TRANSFER_SIMULATION', from: fromId, to: toId, routeId, valid: false, needs: 'powerFactor',
        problem: `The hypothetical load is apparent power (${sourceLoad.value} ${sourceLoad.unit}); the transfer is computed in kW, so a power factor is needed to convert it.` };
    }
    const moved = r.demand.value;
    const full = scenario !== TRANSFER_SCENARIO.BOTH_OPERATIONAL;
    const srcAfterW = full ? 0 : Math.max(0, srcBeforeW - moved);
    const recvId = r.receiving?.id ?? null;
    const util = (w, c) => (Number.isFinite(w) && c ? round1((w / c) * 100) : null);
    const remaining = full ? t.consumersSupplied - r.consumerCount : 0;
    const violations = [
      ...(recvId && r.receiving.afterW > r.receiving.capacityW ? [{ id: recvId, text: `${recvId} above its recorded capacity` }] : []),
      ...(srcAfterW > (cap(fromId) ?? Infinity) ? [{ id: fromId, text: `${fromId} still above its recorded capacity` }] : []),
      ...r.overloads.filter(o => o.id !== recvId).map(o => ({ id: o.id, text: `${o.id} above its recorded capacity` })),
    ];
    return {
      kind: 'LOAD_TRANSFER_SIMULATION', valid: true, from: fromId, to: recvId, routeId, scenario, simulated: true,
      source: { id: fromId, beforeW: srcBeforeW, beforeKind: srcKind, afterW: srcAfterW, capacityW: cap(fromId), beforePct: util(srcBeforeW, cap(fromId)), afterPct: util(srcAfterW, cap(fromId)) },
      receiving: recvId ? { id: recvId, beforeW: r.receiving.beforeW, afterW: r.receiving.afterW, capacityW: r.receiving.capacityW, beforePct: r.receiving.beforePct, afterPct: r.receiving.afterPct } : null,
      transferred: { consumers: r.consumers, demandW: moved, text: fmtPower(moved), coverage: r.demand.coverage },
      remainingAffected: remaining, violations, flags: r.flags, status: violations.length ? ROUTE_STATUS.OVERLOAD : r.status,
      path: r.path,
      notes: ['Virtual only: nothing is switched and nothing is sent to SCADA or to any device.', 'A model-feasible result is not an approved switching plan.',
        ...(srcKind === 'user' ? ['The source loading before the transfer is your hypothetical value; the transferred demand is the model-recorded demand of the group.'] : [])],
      unverified: ALWAYS_UNVERIFIED,
    };
  }

  /** Every route simulated and compared; sorted by violations, restored consumers, transferred demand, data completeness. No route is "recommended". */
  function compare(fromId, toId = null, { scenario = TRANSFER_SCENARIO.BOTH_OPERATIONAL, base = null, sourceLoad = null, pf = null, sortBy = 'violations' } = {}) {
    const t = transfer(fromId, toId, { scenario, base });
    const rows = t.routes.map(r => {
      const s = simulate(fromId, r.receiver?.includes('+') ? null : r.receiver, r.routeId, { scenario, base, sourceLoad, pf });
      return { routeId: r.routeId, receiver: r.receiver, consumers: r.consumerCount, transferredW: r.demand.value, remainingAffected: s.valid ? s.remainingAffected : null,
        violations: s.valid ? s.violations.length : null, completeness: r.demand.coverage.of ? round1((r.demand.coverage.withDemand / r.demand.coverage.of) * 100) : 0,
        status: s.valid ? s.status : r.status, receivingAfterPct: r.receiving?.afterPct ?? null, flags: r.flags.map(f => f.code) };
    });
    const keys = { violations: (a, b) => a.violations - b.violations || b.consumers - a.consumers, consumers: (a, b) => b.consumers - a.consumers, transferred: (a, b) => b.transferredW - a.transferredW,
      remaining: (a, b) => (a.remainingAffected ?? 0) - (b.remainingAffected ?? 0), completeness: (a, b) => b.completeness - a.completeness };
    return { kind: 'ELECTRICAL_SCENARIO_COMPARISON', from: fromId, to: toId, scenario, sortBy, rows: rows.sort(keys[sortBy] ?? keys.violations),
      notes: ['No option is recommended or called safe: each is a modeled result for engineering review.', 'Each route is evaluated alone.'], unverified: ALWAYS_UNVERIFIED };
  }

  return { capacity, overload, transfer, transferBetween, restoration, backup, simulate, compare, loadsBySource, demandOf };
}

/** Loading against a capacity: utilisation, excess, margin and the reduction needed. Exactly rated is "at rating". */
export function assessLoad(load, cap, { label = 'rating', kind = 'model', source = null, unit = 'VA' } = {}) {
  const pct = round1((load / cap) * 100);
  const excess = Math.max(0, load - cap), margin = Math.max(0, cap - load);
  const k = unit === 'VA' ? 'va' : 'w';
  return { against: label, kind, source, capacity: cap, capacityText: fmtPower(cap, k), load, pct, excess, excessText: fmtPower(excess, k), margin, marginText: fmtPower(margin, k),
    reductionNeeded: excess, reductionText: fmtPower(excess, k), status: load > cap ? 'EXCEEDED' : load === cap ? 'AT_LIMIT' : 'WITHIN' };
}
const round1 = x => Math.round(x * 10) / 10;
const round3 = x => Math.round(x * 1000) / 1000;
const statusRank = s => [ROUTE_STATUS.WITHIN, ROUTE_STATUS.VALIDATION, ROUTE_STATUS.UNVERIFIED, ROUTE_STATUS.OVERLOAD, ROUTE_STATUS.NO_ROUTE].indexOf(s);
function summaryOf(routes) {
  const n = s => routes.filter(r => r.status === s).length;
  return [n(ROUTE_STATUS.OVERLOAD) && `${n(ROUTE_STATUS.OVERLOAD)} would overload`, n(ROUTE_STATUS.VALIDATION) && `${n(ROUTE_STATUS.VALIDATION)} need engineering validation`,
    n(ROUTE_STATUS.UNVERIFIED) && `${n(ROUTE_STATUS.UNVERIFIED)} have unverified capacity`].filter(Boolean).join(', ');
}
