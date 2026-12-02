/**
 * The electrical intelligence cards of Ask the Twin, drawn from a saved analysis (electrical/loadAnalysis.js
 * results), never from model text: transformer capacity, overload scenario, load transfer, backup supply, transfer
 * simulation and route comparison. HTML strings (the panel's convention); every value escaped.
 *
 * Interaction is declarative: buttons carry data-el-act, inputs data-el-input, both with data-el (the analysis id);
 * networkTwin.js recalculates with the engine and redraws the card (or only its live part while a slider moves).
 * Critical facts (overloads, missing feasibility) stay visible; long lists and calculations are in <details>.
 */
import { fmtPower, ROUTE_STATUS } from './loadAnalysis.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = x => (Number.isFinite(x) ? `${Number(x.toFixed(1))}%` : '—');
const W = w => (Number.isFinite(w) ? fmtPower(w) : '—');
const VA = v => (Number.isFinite(v) ? fmtPower(v, 'va') : '—');

const ROUTE_LABEL = {
  [ROUTE_STATUS.WITHIN]: ['Within modeled limits', 'ok'], [ROUTE_STATUS.OVERLOAD]: ['Overload', 'bad'], [ROUTE_STATUS.UNVERIFIED]: ['Capacity unverified', 'warn'],
  [ROUTE_STATUS.VALIDATION]: ['Engineering validation required', 'warn'], [ROUTE_STATUS.NO_ROUTE]: ['No valid route', 'neutral'],
};
const SCENARIO_LABEL = { BOTH_OPERATIONAL: 'Both operational', PLANNED_OUTAGE: 'Planned outage', FAILURE: 'Transformer failure' };
const STATUS_TONE = { POWERED: 'ok', DEGRADED: 'warn', NO_POWER: 'bad', OFFLINE: 'warn' };
const STATUS_TEXT = { POWERED: 'Powered', DEGRADED: 'Degraded', NO_POWER: 'No power', OFFLINE: 'Offline', NOT_MONITORED: 'Not monitored', UNKNOWN: 'Unknown' };
const KIND_TEXT = { model: 'IFC model', derived: 'Calculated', user: 'Your value', documented: 'Document', simulated: 'Simulated', unavailable: 'Not available', sensitivity: 'Assumed PF' };

const pill = (text, tone = 'neutral') => `<span class="tw-el-pill is-${esc(tone)}">${esc(text)}</span>`;
const routePill = s => pill(...(ROUTE_LABEL[s] ?? [s, 'neutral']));
const statusPill = st => (st ? pill(STATUS_TEXT[st.status] ?? st.status, STATUS_TONE[st.status] ?? 'neutral') + (st.flag ? ` <small class="tw-el-muted">${esc(st.flag)}</small>` : '') : pill('Status not recorded'));
const kindTag = k => `<small class="tw-el-kind is-${esc(k)}" title="Where this value comes from">${esc(KIND_TEXT[k] ?? k)}</small>`;
const TX_ICON = '<svg class="tw-el-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="15" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const metric = (label, value, kind = null, tone = '') => `<div class="tw-el-m${tone ? ` is-${tone}` : ''}"><span>${esc(label)}</span><b>${esc(value)}</b>${kind ? kindTag(kind) : ''}</div>`;
const act = (id, a, label, extra = '', primary = false) => `<button type="button" class="tw-el-btn${primary ? ' is-primary' : ''}" data-el="${esc(id)}" data-el-act="${esc(a)}"${extra}>${esc(label)}</button>`;
const details = (title, body, open = false) => (body ? `<details class="tw-el-det"${open ? ' open' : ''}><summary>${esc(title)}</summary><div class="tw-el-det-b">${body}</div></details>` : '');
const assetChips = ids => `<div class="tw-el-chips">${ids.map(id => `<button type="button" class="tw-el-chip" data-asset="${esc(id)}">${esc(id)}</button>`).join('')}</div>`;
const list = items => (items?.length ? `<ul class="tw-el-ul">${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '');

/**
 * A semicircular gauge: 0–100% on the arc; above 100% the arc is full and red. neutral: no value (never drawn as 0%).
 * marks: [{pct, label}] ticks (a documented limit).
 */
export function gaugeHtml({ value = null, label = '', sub = '', neutral = false, marks = [] } = {}) {
  const r = 52, cx = 64, cy = 64, len = Math.PI * r;
  const v = Number.isFinite(value) ? value : null;
  const frac = v === null ? 0 : Math.max(0, Math.min(1, v / 100));
  const tone = neutral || v === null ? 'neutral' : v > 100 ? 'bad' : v >= 90 ? 'warn' : 'ok';
  const arc = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const tick = m => { const a = Math.PI * (1 - Math.max(0, Math.min(1, m.pct / 100))); const x1 = cx + (r - 9) * Math.cos(a), y1 = cy - (r - 9) * Math.sin(a), x2 = cx + (r + 5) * Math.cos(a), y2 = cy - (r + 5) * Math.sin(a);
    return `<line class="tw-el-g-mark" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"><title>${esc(m.label)}</title></line>`; };
  return `<figure class="tw-el-gauge is-${tone}" role="img" aria-label="${esc(neutral || v === null ? `${label}: ${sub || 'unavailable'}` : `${label}: ${pct(v)}`)}">
    <svg viewBox="0 0 128 74"><path class="tw-el-g-track" d="${arc}"/>${neutral || v === null ? '' : `<path class="tw-el-g-val" d="${arc}" stroke-dasharray="${(frac * len).toFixed(1)} ${len.toFixed(1)}"/>`}${marks.map(tick).join('')}</svg>
    <figcaption><b>${esc(neutral || v === null ? '—' : pct(v))}</b><span>${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</figcaption></figure>`;
}
/** A horizontal loading bar with its capacity, before → after when both are given. */
function barHtml(label, beforePct, afterPct = null, text = '') {
  const w = x => Math.max(0, Math.min(100, x ?? 0));
  const tone = x => (x > 100 ? 'bad' : x >= 90 ? 'warn' : 'ok');
  return `<div class="tw-el-bar"><div class="tw-el-bar-h"><span>${esc(label)}</span><b>${afterPct === null ? pct(beforePct) : `${pct(beforePct)} → ${pct(afterPct)}`}</b></div>
    <div class="tw-el-bar-t">${afterPct === null ? `<i class="is-${tone(beforePct)}" style="width:${w(beforePct)}%"></i>` : `<i class="is-ghost" style="width:${w(beforePct)}%"></i><i class="is-${tone(afterPct)} is-after" style="width:${w(afterPct)}%"></i>`}<em style="left:100%"></em></div>${text ? `<small>${esc(text)}</small>` : ''}</div>`;
}

// ---- TRANSFORMER_CAPACITY ----
function capacityCard(id, r) {
  const act1 = r.utilisation.active;
  const gauge = act1 ? gaugeHtml({ value: act1.pct, label: 'Model-estimated utilisation', sub: `${r.demand.text} of ${r.recordedCapacity.text ?? '—'} (kW basis)` })
    : gaugeHtml({ neutral: true, label: 'Live loading unavailable', sub: r.recordedCapacity.value ? 'No consumers with demand' : 'No kW capacity in the model' });
  const ap = r.utilisation.apparent;
  const apparent = !ap ? '' : ap.kind === 'user' ? `<p class="tw-el-line">Apparent loading ${pct(ap.pct)} of ${esc(r.rated.text)} at your power factor ${esc(ap.pf)}.</p>`
    : `<p class="tw-el-line">Apparent loading of ${esc(r.rated.text)} at an assumed power factor: ${ap.points.map(p => `<b>${pct(p.pct)}</b> at ${p.pf}`).join(' · ')} ${kindTag('sensitivity')}</p>`;
  const byType = Object.entries(r.demand.byType ?? {}).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...byType.map(([, w]) => w));
  return `<div class="tw-el-head">${TX_ICON}<div><b>${esc(r.assetId)}</b><small>${esc(r.name)}${r.zone ? ` · ${esc(r.zone)}` : ''}</small></div>${statusPill(r.reportedStatus)}</div>
    <div class="tw-el-gwrap">${gauge}<div class="tw-el-grid">
      ${metric('Rated', r.rated.text ?? 'Not recorded', r.rated.kind)}
      ${metric('Recorded capacity', r.recordedCapacity.text ?? 'Not recorded', r.recordedCapacity.kind)}
      ${metric('Voltage', [r.voltages.primary.text, r.voltages.secondary.text].filter(Boolean).join(' / ') || 'Not recorded', 'model')}
      ${metric('Modelled demand', `${r.demand.text} · ${r.demand.consumers} consumer${r.demand.consumers === 1 ? '' : 's'}`, 'model')}
      ${r.headroom ? metric('Headroom', r.headroom.text, 'derived', r.headroom.value < 0 ? 'bad' : '') : ''}
      ${metric('Measured load', 'Unavailable', 'unavailable')}
    </div></div>
    ${apparent}
    ${r.demand.missing.length ? `<p class="tw-el-warn">Demand coverage: ${r.demand.withDemand} of ${r.demand.consumers} consumers have a recorded demand.</p>` : ''}
    ${details(`Connected consumers (${r.demand.consumers})`, assetChips(r.demand.ids) + (r.demand.alreadyWithoutPower.length ? `<p class="tw-el-muted">Already without power, not counted: ${esc(r.demand.alreadyWithoutPower.join(', '))}</p>` : ''))}
    ${details('Demand by equipment type', byType.map(([t, w]) => `<div class="tw-el-tbar"><span>${esc(t.toLowerCase().replace(/_/g, ' '))}</span><i style="width:${Math.round((w / max) * 100)}%"></i><b>${esc(W(w))}</b></div>`).join(''))}
    ${details('Calculation and assumptions', list([...r.notes, ...(r.impliedPf ? [`The recorded capacity equals the rating at a power factor of ${r.impliedPf.value}: a ratio of the two model values, not a measurement.`] : [])]))}
    ${details('Sources', list(['IFC model: SuperDNA_PowerNetwork.Rating, CapacitykW, DemandkW of each consumer', 'Operational status: SuperDNA_AssetStatus', 'No live measurement (SCADA) is connected']))}
    <div class="tw-el-acts">${act(id, 'consumers', 'Analyse connected loads')}${r.rated.value ? act(id, 'overload', 'Simulate overload', '', true) : ''}${act(id, 'specs', 'View specifications')}${act(id, 'locate', 'Locate transformer')}</div>`;
}

// ---- OVERLOAD_SIMULATION ----
/** The part redrawn while the slider moves. */
export function overloadLiveHtml(r) {
  const v = r.vsRating, l = r.vsLimit, kw = r.vsRecordedCapacity;
  const status = v ? (v.status === 'EXCEEDED' ? ['Nameplate rating exceeded', 'bad'] : v.status === 'AT_LIMIT' ? ['At the nameplate rating', 'warn'] : ['Within the nameplate rating', 'ok']) : null;
  return `${v ? gaugeHtml({ value: v.pct, label: 'Scenario utilisation', sub: `${r.loadVA.text} of ${v.capacityText}`, marks: l ? [{ pct: (l.capacity / v.capacity) * 100, label: `Documented limit ${l.capacityText}` }] : [] })
    : gaugeHtml({ neutral: true, label: 'Rating comparison unavailable', sub: r.loadVA.why ?? 'no MVA rating' })}
    <div class="tw-el-grid">
      ${metric('Scenario load', r.scenarioLoad.text, 'user')}
      ${metric('Rated', r.rated.text ?? 'Not recorded', r.rated.kind)}
      ${v ? metric('Utilisation', pct(v.pct), 'derived', v.status === 'EXCEEDED' ? 'bad' : '') : ''}
      ${v ? metric(v.status === 'EXCEEDED' ? 'Excess' : 'Margin', v.status === 'EXCEEDED' ? v.excessText : v.marginText, 'derived', v.status === 'EXCEEDED' ? 'bad' : '') : ''}
      ${v?.status === 'EXCEEDED' ? metric('Reduce by', v.reductionText, 'derived') : ''}
      ${kw ? metric('Against recorded capacity', `${pct(kw.pct)} of ${kw.capacityText}`, 'derived', kw.status === 'EXCEEDED' ? 'bad' : '') : ''}
    </div>
    ${status ? `<p class="tw-el-status is-${status[1]}">${esc(status[0])}</p>` : ''}
    ${l ? `<p class="tw-el-line">Documented operating limit ${esc(l.capacityText)}: ${l.status === 'EXCEEDED' ? `exceeded by ${esc(l.excessText)}` : `margin ${esc(l.marginText)}`} ${kindTag('documented')} <small class="tw-el-muted">${esc(l.source ?? '')}</small></p>` : ''}
    ${r.risks.length ? `<ul class="tw-el-risks">${r.risks.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
}
function overloadCard(id, r, params) {
  const rated = r.rated.value;
  const unit = params.load.unit;
  const isVA = /VA$/i.test(unit);
  const div = { MVA: 1e6, kVA: 1e3, VA: 1 }[unit] ?? 1e6;
  const max = rated ? Math.ceil((rated * 1.6) / div) : Math.max(1, params.load.value * 2);
  const step = max > 50 ? 1 : 0.1;
  return `<div class="tw-el-head">${TX_ICON}<div><b>${esc(r.assetId)}</b><small>Capacity scenario · hypothetical load, not measured</small></div>${pill('Simulated', 'info')}</div>
    <div class="tw-el-ctl">
      <label class="tw-el-sl"><span>Scenario load</span><input type="range" min="0" max="${max}" step="${step}" value="${esc(params.load.value)}" data-el="${esc(id)}" data-el-input="load" aria-label="Scenario load in ${esc(unit)}"></label>
      <label class="tw-el-num"><input type="number" min="0" step="${step}" value="${esc(params.load.value)}" data-el="${esc(id)}" data-el-input="loadNum" aria-label="Scenario load value">
        <select data-el="${esc(id)}" data-el-input="unit" aria-label="Unit">${['MVA', 'kVA', 'MW', 'kW'].map(u => `<option${u === unit ? ' selected' : ''}>${u}</option>`).join('')}</select></label>
      ${!isVA ? `<label class="tw-el-num"><span>PF</span><input type="number" min="0.05" max="1" step="0.01" value="${esc(params.powerFactor ?? '')}" placeholder="—" data-el="${esc(id)}" data-el-input="pf" aria-label="Power factor"></label>` : ''}
    </div>
    <div class="tw-el-live" data-el-live="${esc(id)}">${overloadLiveHtml(r)}</div>
    <p class="tw-el-note">${esc(r.notes[0])} ${esc(r.notes[1])}</p>
    ${details('Calculation', list([`Utilisation = scenario apparent load ÷ rated apparent power × 100.`, 'Excess = max(0, load − rating); margin = max(0, rating − load).', ...(r.loadVA.kind === 'derived' ? [`Converted with ${r.loadVA.source}.`] : []), ...(r.modelledDemand ? [`For reference, model-recorded demand today: ${r.modelledDemand.text} (kW).`] : []), r.notes[2]]))}
    <div class="tw-el-acts">${act(id, 'reduce', 'Explore load reduction', '', true)}${act(id, 'backup', 'Check alternate supply')}${act(id, 'transfer', 'Simulate load transfer')}</div>`;
}

// ---- LOAD_TRANSFER_ANALYSIS / LOAD_TRANSFER_DIRECTION ----
function routeTable(id, d, selected) {
  if (!d.routes.length) return `<p class="tw-el-warn">No transfer route from ${esc(d.from)}${d.to ? ` to ${esc(d.to)}` : ''} in the model.</p>`;
  return `<div class="tw-el-routes" role="table" aria-label="Transfer routes from ${esc(d.from)}">
    <div class="tw-el-rt is-h" role="row"><span>Route</span><span>Consumers</span><span>Demand</span><span>Receiving after</span><span>Assessment</span></div>
    ${d.routes.map(r => `<button type="button" class="tw-el-rt${r.routeId === selected ? ' is-sel' : ''}" role="row" data-el="${esc(id)}" data-el-act="route" data-route="${esc(r.routeId)}" data-dir="${esc(d.from)}">
      <span><b>${esc(r.routeId)}</b><small>${esc(r.device.type.toLowerCase().replace(/_/g, ' '))} → ${esc(r.receiver ?? '—')}</small></span><span>${r.consumerCount}</span><span>${esc(r.demand.text)}</span>
      <span>${r.receiving ? `${pct(r.receiving.afterPct)}` : '—'}</span><span>${routePill(r.status)}</span></button>`).join('')}
  </div>`;
}
function blockersOf(d, routeId) {
  const r = d.routes.find(x => x.routeId === routeId) ?? d.routes[0];
  return r ? r.flags.filter(f => f.code !== 'DEMAND_MISSING') : [];
}
function txCard(id, status, load) {
  const p = load?.capacityW && Number.isFinite(load.loadW) ? (load.loadW / load.capacityW) * 100 : null;
  return `<div class="tw-el-tx">${TX_ICON}<b>${esc(id)}</b>${statusPill(status)}
    ${p !== null ? barHtml('Model-estimated', p, null, `${W(load.loadW)} of ${W(load.capacityW)} · headroom ${W(load.capacityW - load.loadW)}`) : '<small class="tw-el-muted">Capacity not recorded</small>'}</div>`;
}
function transferCard(id, r, ui) {
  const dirs = r.kind === 'LOAD_TRANSFER_ANALYSIS' ? r.directions : [r];
  const di = Math.min(ui.dir ?? 0, dirs.length - 1);
  const d = dirs[di];
  const sel = ui.route ?? d.routes[0]?.routeId ?? null;
  const pair = r.kind === 'LOAD_TRANSFER_ANALYSIS';
  const flags = blockersOf(d, sel);
  const anyOverload = d.routes.some(x => x.status === ROUTE_STATUS.OVERLOAD);
  return `<div class="tw-el-head">${TX_ICON}<div><b>${pair ? `${esc(r.between[0])} ⇄ ${esc(r.between[1])}` : `${esc(d.from)} → ${esc(d.to ?? 'other sources')}`}</b><small>Load transfer · ${esc(SCENARIO_LABEL[r.scenario])}</small></div>${pill('Modeled', 'info')}</div>
    ${pair ? `${ui.hideHeadline ? '' : `<p class="tw-el-headline">${esc(r.headline)}</p>`}
    <div class="tw-el-pair">${txCard(r.between[0], r.directions[0].source.reportedStatus, r.directions[0].source)}
      <div class="tw-el-arrows"><span class="${di === 0 ? 'is-on' : ''}">→ ${r.directions[0].routes.length}</span><span class="${di === 1 ? 'is-on' : ''}">← ${r.directions[1].routes.length}</span><small>routes</small></div>
      ${txCard(r.between[1], r.directions[1].source.reportedStatus, r.directions[1].source)}</div>
    <div class="tw-el-facts">${metric('Transfer connectivity', r.connectivity ? 'Exists' : 'None', 'model', r.connectivity ? '' : 'bad')}${metric('Capacity feasibility', r.feasibilityEstablished ? 'Within limits on some routes' : 'Not established', 'derived', r.feasibilityEstablished ? '' : 'warn')}
      ${metric('Restrictions', r.restrictions.length ? r.restrictions.map(x => `${x.id} ${STATUS_TEXT[x.status.status] ?? x.status.status}`).join(', ') : 'None reported', 'model', r.restrictions.length ? 'warn' : '')}${metric('Engineering validation', r.validationRequired ? 'Required' : 'Not flagged', 'derived', r.validationRequired ? 'warn' : '')}</div>` : ''}
    <div class="tw-el-seg" role="group" aria-label="Direction">${dirs.map((x, i) => `<button type="button" data-el="${esc(id)}" data-el-act="dir" data-i="${i}" aria-pressed="${i === di}">${esc(x.from)} → ${esc(x.to ?? 'any')}</button>`).join('')}</div>
    <div class="tw-el-seg" role="group" aria-label="Scenario">${Object.entries(SCENARIO_LABEL).map(([k, v]) => `<button type="button" data-el="${esc(id)}" data-el-act="scenario" data-scenario="${k}" aria-pressed="${k === r.scenario}">${esc(v)}</button>`).join('')}</div>
    ${routeTable(id, d, sel)}
    ${flags.length ? `<ul class="tw-el-flags">${flags.map(f => `<li>${esc(f.text)}</li>`).join('')}</ul>` : ''}
    ${anyOverload ? '<p class="tw-el-warn">A route marked Overload reconnects its consumers only by exceeding a modeled capacity: it is not a restoration or transfer option as it stands.</p>' : ''}
    ${d.alreadyWithoutPower?.length ? `<p class="tw-el-muted">Already without power before the transfer, not counted: ${esc(d.alreadyWithoutPower.join(', '))}</p>` : ''}
    ${details('Not verified by the model', list([...(r.unverified ?? d.unverified), ...d.notes]))}
    ${d.routes.length ? details(`Consumers on ${sel}`, assetChips(d.routes.find(x => x.routeId === sel)?.consumers ?? [])) : ''}
    <div class="tw-el-acts">${act(id, 'routes', 'View transfer routes')}${d.routes.length ? act(id, 'simulate', 'Simulate transfer', '', true) : ''}${d.routes.length > 1 ? act(id, 'compare', 'Compare alternatives') : ''}</div>`;
}

// ---- BACKUP_SUPPLY_ANALYSIS ----
function backupCard(id, r) {
  const e = r.emergency, s = e.segments;
  const total = e.newlyInterrupted.length || 1;
  const seg = (n, tone, label) => (n ? `<i class="is-${tone}" style="flex:${n}" title="${esc(`${label}: ${n}`)}"></i>` : '');
  const p = r.preventive;
  return `<div class="tw-el-head">${TX_ICON}<div><b>${esc(r.assetId)}</b><small>Backup supply</small></div>${statusPill(r.reportedStatus)}</div>
    <div class="tw-el-strats">
      <section class="tw-el-strat"><h4>A · Prevent overload <small>${esc(r.assetId)} stays in service</small></h4>
        ${p.routes.length ? `<p class="tw-el-line">${p.routes.length} route${p.routes.length === 1 ? '' : 's'} to ${esc(p.receivers.join(', ') || 'another source')}; ${p.withinLimits.length} within modeled capacity.</p>` : '<p class="tw-el-warn">No transfer route in the model.</p>'}
        ${p.blockers.includes('PARALLEL_OPERATION') || p.blockers.includes('GROUP_ISOLATION') ? '<p class="tw-el-status is-warn">Engineering validation required</p>' : ''}
        ${list(p.blockers.map(b => ({ PARALLEL_OPERATION: 'Moving load while both sources are energized would parallel them (not verified).', GROUP_ISOLATION: 'No device in the model separates part of the load: groups move whole.', VOLTAGE: 'Different voltages across a route.', DEMAND_MISSING: 'Some consumers have no recorded demand.', RECEIVER_DEMAND_MISSING: 'The receiving side has consumers without recorded demand.' }[b] ?? b)))}
      </section>
      <section class="tw-el-strat"><h4>B · Restore after failure <small>if ${esc(r.assetId)} shuts down</small></h4>
        <div class="tw-el-kpis">${metric('Newly interrupted', String(e.newlyInterrupted.length), 'derived')}${metric('Already without power', String(e.alreadyWithoutPower.length), 'model')}
          ${metric('Restorable within limits', String(s.restorableWithinLimits.length), 'derived')}${metric('Needs validation', String(s.reconnectableNeedsValidation.length), 'derived', s.reconnectableNeedsValidation.length ? 'warn' : '')}${metric('Not reconnectable', String(s.notReconnectable.length), 'derived', s.notReconnectable.length ? 'bad' : '')}</div>
        <div class="tw-el-segbar" role="img" aria-label="${esc(`Of ${e.newlyInterrupted.length} interrupted: ${s.restorableWithinLimits.length} restorable within limits, ${s.reconnectableNeedsValidation.length} reconnectable only with an overload or unverified capacity, ${s.notReconnectable.length} not reconnectable`)}">${seg(s.restorableWithinLimits.length, 'ok', 'Restorable within limits')}${seg(s.reconnectableNeedsValidation.length, 'warn', 'Potentially reconnectable, needs validation')}${seg(s.notReconnectable.length, 'bad', 'Not reconnectable')}${total && !e.newlyInterrupted.length ? '<i class="is-neutral" style="flex:1"></i>' : ''}</div>
        <p class="tw-el-muted">${esc(e.interruptedDemand.text)} of modelled demand interrupted. Each route evaluated alone.</p>
        ${e.routes.filter(x => x.status === ROUTE_STATUS.OVERLOAD).map(x => `<p class="tw-el-warn">${esc(x.routeId)}: ${x.consumerCount} potentially reconnectable, with a modeled overload of ${esc(x.overloads.map(o => o.id).join(', '))}: not a restoration plan.</p>`).join('')}
      </section>
    </div>
    ${details('Restoration routes', routeTable(id, { from: r.assetId, to: null, routes: e.routes }, null))}
    ${details('Not verified by the model', list([...r.unverified, ...e.notes]))}
    <div class="tw-el-acts">${act(id, 'preventive', 'Analyse preventive transfer', '', true)}${act(id, 'compareBackup', 'Compare backup routes')}${act(id, 'affected', 'Show affected consumers')}${e.routes.length ? act(id, 'restore', 'Simulate restoration') : ''}</div>`;
}

// ---- LOAD_TRANSFER_SIMULATION ----
function simulationCard(id, r, ui, routes = []) {
  if (!r.valid) return `<div class="tw-el-head">${TX_ICON}<div><b>Load transfer simulation</b><small>${esc(r.from)}${r.to ? ` → ${esc(r.to)}` : ''}</small></div></div><p class="tw-el-warn">${esc(r.problem)}</p>`;
  const view = ui.view ?? 'compare';
  const bars = side => (!side ? '' : view === 'before' ? barHtml(side.id, side.beforePct, null, `${W(side.beforeW)} of ${W(side.capacityW)}`)
    : view === 'after' ? barHtml(side.id, side.afterPct, null, `${W(side.afterW)} of ${W(side.capacityW)}`) : barHtml(side.id, side.beforePct, side.afterPct, `${W(side.beforeW)} → ${W(side.afterW)} of ${W(side.capacityW)}`));
  return `<div class="tw-el-head">${TX_ICON}<div><b>${esc(r.from)} → ${esc(r.to ?? '—')} via ${esc(r.routeId)}</b><small>Load transfer simulation · ${esc(SCENARIO_LABEL[r.scenario])}</small></div>${pill('Simulated', 'info')}</div>
    <div class="tw-el-seg" role="group" aria-label="View">${['before', 'after', 'compare'].map(v => `<button type="button" data-el="${esc(id)}" data-el-act="view" data-view="${v}" aria-pressed="${v === view}">${v[0].toUpperCase()}${v.slice(1)}</button>`).join('')}
      <button type="button" data-el="${esc(id)}" data-el-act="reset">Reset</button></div>
    ${routes.length > 1 ? `<label class="tw-el-num"><span>Route</span><select data-el="${esc(id)}" data-el-input="route">${routes.map(x => `<option${x === r.routeId ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>` : ''}
    <div class="tw-el-sides">${bars(r.source)}${bars(r.receiving)}</div>
    ${r.source.beforeKind === 'user' ? `<p class="tw-el-muted">${esc(r.source.id)} before: your hypothetical loading ${esc(W(r.source.beforeW))}.</p>` : ''}
    <div class="tw-el-kpis">${metric('Transferred', `${r.transferred.text} · ${r.transferred.consumers.length} consumer${r.transferred.consumers.length === 1 ? '' : 's'}`, 'model')}
      ${metric('Remaining affected', String(r.remainingAffected), 'derived', r.remainingAffected ? 'warn' : '')}${metric('Capacity violations', String(r.violations.length), 'derived', r.violations.length ? 'bad' : '')}${metric('Unverified constraints', String(r.unverified.length + r.flags.length), 'derived', 'warn')}</div>
    <p class="tw-el-status is-${(ROUTE_LABEL[r.status] ?? [0, 'neutral'])[1]}">${esc((ROUTE_LABEL[r.status] ?? [r.status])[0])}</p>
    ${r.violations.length ? `<ul class="tw-el-flags is-bad">${r.violations.map(v => `<li>${esc(v.text)}</li>`).join('')}</ul>` : ''}
    ${r.flags.length ? `<ul class="tw-el-flags">${r.flags.map(f => `<li>${esc(f.text)}</li>`).join('')}</ul>` : ''}
    ${details(`Consumers moved (${r.transferred.consumers.length})`, assetChips(r.transferred.consumers))}
    ${details('Not verified by the model', list([...r.unverified, ...r.notes]))}
    <div class="tw-el-acts">${act(id, 'showSim', 'Show on map', '', true)}${routes.length > 1 ? act(id, 'compare', 'Compare alternatives') : ''}</div>`;
}

// ---- ELECTRICAL_SCENARIO_COMPARISON ----
function comparisonCard(id, r) {
  return `<div class="tw-el-head">${TX_ICON}<div><b>${esc(r.from)}${r.to ? ` → ${esc(r.to)}` : ''}: transfer options</b><small>${esc(SCENARIO_LABEL[r.scenario])} · each route alone</small></div>${pill('Modeled', 'info')}</div>
    <label class="tw-el-num"><span>Sort by</span><select data-el="${esc(id)}" data-el-input="sortBy">${[['violations', 'Capacity violations'], ['consumers', 'Consumers'], ['transferred', 'Transferred demand'], ['remaining', 'Remaining interrupted'], ['completeness', 'Data completeness']]
      .map(([k, v]) => `<option value="${k}"${k === r.sortBy ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
    <div class="tw-el-cmp" role="table">
      <div class="tw-el-ct is-h" role="row"><span>Route</span><span>To</span><span>Consumers</span><span>Moved</span><span>Remaining</span><span>Violations</span><span>Data</span><span>Assessment</span></div>
      ${r.rows.map(x => `<button type="button" class="tw-el-ct" role="row" data-el="${esc(id)}" data-el-act="simRoute" data-route="${esc(x.routeId)}" data-to="${esc(x.receiver ?? '')}">
        <span><b>${esc(x.routeId)}</b></span><span>${esc(x.receiver ?? '—')}</span><span>${x.consumers}</span><span>${esc(W(x.transferredW))}</span><span>${x.remainingAffected ?? '—'}</span>
        <span class="${x.violations ? 'is-bad' : ''}">${x.violations ?? '—'}</span><span>${pct(x.completeness)}</span><span>${routePill(x.status)}</span></button>`).join('')}
    </div>
    <p class="tw-el-note">${esc(r.notes[0])}</p>
    ${details('Not verified by the model', list(r.unverified))}`;
}

/**
 * The card of a saved analysis: {id, tool, params, result, ui}. `routes`: route ids for a simulation's selector.
 */
export function electricalCardHtml(rec, { routes = [] } = {}) {
  const { id, result: r, params = {}, ui = {} } = rec;
  const body = r.kind === 'TRANSFORMER_CAPACITY' ? capacityCard(id, r)
    : r.kind === 'OVERLOAD_SIMULATION' ? overloadCard(id, r, params)
      : r.kind === 'LOAD_TRANSFER_ANALYSIS' || r.kind === 'LOAD_TRANSFER_DIRECTION' ? transferCard(id, r, ui)
        : r.kind === 'BACKUP_SUPPLY_ANALYSIS' ? backupCard(id, r)
          : r.kind === 'LOAD_TRANSFER_SIMULATION' ? simulationCard(id, r, ui, routes)
            : r.kind === 'ELECTRICAL_SCENARIO_COMPARISON' ? comparisonCard(id, r) : `<p class="tw-el-warn">Unknown analysis ${esc(r.kind)}.</p>`;
  const report = r.kind !== 'LOAD_TRANSFER_SIMULATION' || r.valid ? `<div class="tw-el-acts is-report">${act(id, 'report', 'Prepare report')}</div>` : '';
  return `<div class="tw-el" data-el-card="${esc(id)}" data-el-kind="${esc(r.kind)}">${body}${report}<p class="tw-el-foot">${esc(id)} · from the IFC model${rec.model ? ` ${esc(rec.model)}` : ''} · modeled, not measured</p></div>`;
}

/** One line for the conversation history: what a card showed (for Claude's next turn). */
export function analysisSummary(rec) {
  const r = rec.result;
  switch (r.kind) {
    case 'TRANSFORMER_CAPACITY': return `${r.assetId}: rated ${r.rated.text ?? 'n/a'}, recorded capacity ${r.recordedCapacity.text ?? 'n/a'}, modelled demand ${r.demand.text}${r.utilisation.active ? ` (${r.utilisation.active.pct}% of the kW capacity)` : ''}; no measured load.`;
    case 'OVERLOAD_SIMULATION': return `${r.assetId} at a hypothetical ${r.scenarioLoad.text}: ${r.vsRating ? `${r.vsRating.pct}% of ${r.vsRating.capacityText}, ${r.vsRating.status === 'EXCEEDED' ? `${r.vsRating.excessText} above it` : `${r.vsRating.marginText} margin`}` : 'no rating comparison (power factor needed)'}.`;
    case 'LOAD_TRANSFER_ANALYSIS': return `${r.headline} Scenario ${r.scenario}.`;
    case 'LOAD_TRANSFER_DIRECTION': return `${r.routes.length} transfer route(s) from ${r.from}; scenario ${r.scenario}.`;
    case 'BACKUP_SUPPLY_ANALYSIS': return `${r.assetId} backup: preventive routes ${r.preventive.routes.length}; if it fails ${r.emergency.newlyInterrupted.length} interrupted, ${r.emergency.segments.restorableWithinLimits.length} restorable within limits, ${r.emergency.segments.reconnectableNeedsValidation.length} need validation.`;
    case 'LOAD_TRANSFER_SIMULATION': return r.valid ? `Simulated ${r.from} → ${r.to} via ${r.routeId}: ${r.transferred.text} moved; ${r.receiving?.id ?? ''} ${r.receiving?.beforePct}% → ${r.receiving?.afterPct}%; ${r.violations.length} violation(s).` : r.problem;
    case 'ELECTRICAL_SCENARIO_COMPARISON': return `${r.rows.length} transfer options from ${r.from} compared (${r.scenario}).`;
    default: return r.kind;
  }
}
