/**
 * Equipment Intelligence (Phase 2.5.2), a tab of Models & Documents: equipment schedules read into records, validated
 * against approved requirements, matched to IFC elements and compared with them.
 *
 *   Equipment Register   every piece of equipment, its sources, IFC match, completeness and findings; profile on click
 *   Information Gaps     confirmed gaps (approved requirements) apart from observations and unconfirmed requirements
 *   Schedule vs Model    confirmed matches only: original and normalised values side by side; highlight in the viewer
 *   Mapping & Sources    (administration) schedules, versions, extraction, column mappings, matching proposals, comparisons
 * Nothing here changes a model or sends anything; a draft information request is copied by the user.
 */
import { piRequest } from '../ui/api.js';
import { esc, fmtTime, icon } from '../ui/dom.js';
import { createDrawer, emptyState, errorState, loadingState, panel, pill, segmented } from '../ui/components.js';
import { mountViewerPanel } from '../ui/viewerPanel.js';
import { openDraftEditor } from './knowledge.js';
import './views.css';

const TABS = [['register', 'Equipment Register'], ['gaps', 'Information Gaps'], ['compare', 'Schedule vs Model'], ['sources', 'Mapping & Sources']];
const IFC = { confirmed: ['ok', 'Confirmed'], proposed: ['info', 'Proposed'], ambiguous: ['warn', 'Needs a choice'], unmatched: ['unk', 'Not in model'], rejected: ['unk', 'Rejected'], revalidate: ['warn', 'Revalidate'], 'no model': ['unk', 'No model'], 'mapping first': ['unk', 'Mapping first'] };
const CMP = { match: ['ok', 'Match'], equivalent: ['ok', 'Equivalent (converted)'], conflict: ['bad', 'Conflict'], missing_schedule: ['warn', 'Missing in schedule'], missing_model: ['warn', 'Missing in model'], missing_both: ['unk', 'Missing in both'],
  incompatible_units: ['bad', 'Incompatible units'], mapping_unconfirmed: ['unk', 'Mapping unconfirmed'], insufficient: ['unk', 'Insufficient evidence'] };
const MAP = { approved: ['ok', 'Approved'], proposed: ['warn', 'Proposed'], none: ['unk', 'Not mapped'] };
const p2 = (map, k) => pill(...(map[k] ?? ['unk', String(k ?? '—').replace(/_/g, ' ')]));
const KEY_PROPS = ['airflow', 'water_flow', 'electrical_input_power', 'motor_output_power', 'heating_capacity', 'cooling_capacity', 'voltage', 'current', 'phase', 'external_static_pressure', 'pump_head', 'manufacturer', 'model_number', 'supplier', 'weight'];
const shown = p => (p.state === 'value' ? `${p.raw}${p.unitRaw ? ` ${p.unitRaw}` : ''}` : p.state === 'empty' ? `<span class="pi-muted">${esc(p.raw || 'blank')}</span>` : `<span class="pi-text-warn">${esc(p.raw ?? '')} · ${esc(String(p.state).replace(/_/g, ' '))}</span>`);

export function mountEquipment({ host, app }) {
  const params = new URLSearchParams(location.search);
  const st = { tab: TABS.some(t => t[0] === params.get('eqtab')) ? params.get('eqtab') : 'register', filters: {}, selected: params.get('eq') ?? null, panel: null, disposed: false, doc: null, table: null };
  const drawer = createDrawer();
  host.innerHTML = `<div class="eq"><div class="eq-head">${segmented(TABS, st.tab, 'data-eqtab')}<div class="pi-actions" data-eq="actions"></div></div><div class="eq-body"></div></div>`;
  const body = host.querySelector('.eq-body');
  const setUrl = () => { const p = new URLSearchParams(location.search); p.set('eqtab', st.tab); if (st.selected) p.set('eq', st.selected); else p.delete('eq'); history.replaceState(null, '', `?${p}`); };
  const run = async (fn, btn) => { if (btn) btn.disabled = true; try { await fn(); return true; } catch (error) { drawer.open({ title: 'Not done', body: `<p class="pi-alert pi-tone-bad">${esc(error.message)}</p>` }); return false; } finally { if (btn) btn.disabled = false; } };

  async function actions() {
    const d = await piRequest('/intel/equipment/documents').catch(() => null);
    st.canEdit = d?.canEdit; st.ai = d?.ai ?? 'off';
    const pending = d ? d.candidates.filter(c => !c.processed).length : 0;
    host.querySelector('[data-eq="actions"]').innerHTML = d?.canEdit ? `<button type="button" class="pi-btn pi-btn-sm ${pending ? 'pi-btn-primary' : ''}" data-act="process">${icon('sync', 15)} Read schedules${pending ? ` (${pending} new)` : ''}</button>` : '<span class="pi-small pi-muted">Read-only: changes need project administrator rights.</span>';
  }

  // ---------------------------------------------------------------- register
  async function register() {
    const d = await piRequest('/intel/equipment/register');
    st.register = d.equipment;
    const f = st.filters;
    const rows = d.equipment.filter(e => (!f.q || `${e.identifier} ${e.description ?? ''} ${e.system ?? ''} ${e.location ?? ''}`.toLowerCase().includes(f.q.toLowerCase())) && (!f.category || e.category === f.category) && (!f.source || e.sources.includes(f.source)) && (!f.ifc || e.ifc === f.ifc));
    const opt = (k, vals, label) => `<label class="pi-field rq-filter">${label}<select data-filter="${k}"><option value="">All</option>${[...new Set(vals.filter(Boolean))].sort().map(v => `<option ${f[k] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
    const n = k => d.equipment.filter(e => e.ifc === k).length;
    body.innerHTML = `<div class="kg-stats">${[['Equipment', d.equipment.length], ['Schedules', new Set(d.equipment.flatMap(e => e.sources)).size], ['Matched to the model', d.models ? `${n('confirmed')} confirmed · ${n('proposed') + n('ambiguous')} to review` : 'no model'],
      ['Confirmed gaps', d.equipment.reduce((s, e) => s + e.gaps, 0)], ['Observations', d.equipment.reduce((s, e) => s + e.observations, 0)]].map(([l, v]) => `<div class="rc-stat"><div><b>${esc(String(v))}</b><span>${esc(l)}</span></div></div>`).join('')}</div>
      <div class="rq-filters"><label class="pi-field rq-filter">Search<input data-filter="q" value="${esc(f.q ?? '')}" placeholder="tag, description, system"></label>${opt('category', d.equipment.map(e => e.category), 'Type')}${opt('source', d.equipment.flatMap(e => e.sources), 'Source document')}${opt('ifc', d.equipment.map(e => e.ifc), 'IFC match')}</div>
      ${panel({ title: `Equipment register (${rows.length})`, iconName: 'cube', bodyCls: 'flush pi-panel-scroll', cls: 'rq-list', body: rows.length ? `<table class="pi-table"><thead><tr><th>Equipment</th><th>Type</th><th>System / location</th><th>Sources</th><th>IFC match</th><th>Information</th><th>Findings</th></tr></thead><tbody>
        ${rows.map(e => `<tr class="rq-row" data-eqkey="${esc(e.key)}"><td><div class="pi-cell-2"><b>${esc(e.identifier ?? '(no identifier)')}</b><small class="pi-muted">${esc(e.description ?? '')}${e.spellings?.length > 1 ? ` · also written ${esc(e.spellings.filter(s => s !== e.identifier).join(', '))}` : ''}</small></div></td>
          <td class="pi-small">${esc(e.category ?? 'not established')}</td><td class="pi-small">${esc([e.system, e.location].filter(Boolean).join(' · ') || '—')}</td><td class="pi-small">${e.sources.map(esc).join('<br>')}</td>
          <td>${p2(IFC, e.ifc)}</td><td>${e.mapping === 'approved' ? `<div class="eq-bar"><i style="width:${e.completeness ?? 0}%"></i></div><span class="pi-small">${e.completeness ?? 0}% of mapped fields stated</span>` : pill('unk', 'Mapping not approved')}</td>
          <td class="pi-small">${e.gaps ? pill('bad', `${e.gaps} gap${e.gaps > 1 ? 's' : ''}`) : ''} ${e.observations ? pill('unk', `${e.observations} observation${e.observations > 1 ? 's' : ''}`) : ''}${!e.gaps && !e.observations ? '—' : ''}</td></tr>`).join('')}</tbody></table>`
        : emptyState({ icon: 'cube', title: 'No equipment yet', text: 'Read the project\'s equipment schedules (documents classified as equipment schedule in Project setup), then approve their column mappings in Mapping & Sources.' }) })}`;
    if (st.selected && rows.some(e => e.key === st.selected)) void openProfile(st.selected);
  }

  async function openProfile(key) {
    st.selected = key; setUrl();
    const p = await piRequest(`/intel/equipment/equipment/${encodeURIComponent(key)}`);
    const props = [...new Set(p.records.flatMap(r => Object.keys(r.props)))].sort((a, b) => (KEY_PROPS.indexOf(a) + 1 || 99) - (KEY_PROPS.indexOf(b) + 1 || 99));
    const top = props.filter(k => KEY_PROPS.includes(k)).slice(0, 8), rest = props.filter(k => !top.includes(k));
    const cell = (r, k) => (r.props[k] ? shown(r.props[k]) : '<span class="pi-muted">no column</span>');
    const propTable = ks => `<table class="pi-table"><thead><tr><th>Property</th>${p.records.map(r => `<th class="pi-small">${esc(r.fileName)}<br><span class="pi-muted">${esc(r.ref)}</span></th>`).join('')}</tr></thead><tbody>${ks.map(k => `<tr><td>${esc(p.records.find(r => r.props[k])?.props[k].label ?? k)}</td>${p.records.map(r => `<td class="pi-small">${cell(r, k)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const d0 = p.delivery[0];
    const el = drawer.open({ title: p.identifier, subtitle: `${p.category ?? 'type not established'}${p.system ? ` · ${p.system}` : ''}${p.location ? ` · ${p.location}` : ''}`, width: 820, body: `
      <div class="pi-alert ${p.gaps.length || p.conflicts.length ? 'pi-tone-warn' : 'pi-tone-info'}"><b>Next action:</b> ${esc(p.nextAction)}</div>
      <p class="pi-section-title">Key properties</p>${top.length ? propTable(top) : '<p class="pi-small pi-muted">No key property mapped.</p>'}
      ${rest.length ? `<details class="kg-fold"><summary>All mapped properties (${props.length})</summary>${propTable(rest)}</details>` : ''}
      ${p.crossDocument.separate.map(s => `<p class="pi-small pi-muted">${icon('info', 13)} ${esc(s.note)}</p>`).join('')}
      ${p.conflicts.length ? `<p class="pi-section-title">Conflicting values (${p.conflicts.length})</p><ul class="pi-list rq-trail">${p.conflicts.map(c => `<li><span>${pill('bad', c.kind)} <b>${esc(c.label)}</b>: ${c.values ? c.values.map(v => `${esc(v.raw)} ${esc(v.unit ?? '')} (${esc(v.fileName)})`).join(' vs ') : `schedule ${esc(c.schedule?.raw ?? '—')} ${esc(c.schedule?.unit ?? '')} vs model ${esc(c.model?.raw ?? '—')} ${esc(c.model?.unit ?? '')}`} <span class="pi-muted">${esc(c.reason ?? '')}</span></span></li>`).join('')}</ul>
        <p class="pi-small pi-muted">${p.precedence === 'not_established' ? 'Source precedence is not established by the project: neither source is assumed correct.' : `By an authorised decision the ${esc(p.precedence)} takes precedence.`}</p>` : ''}
      ${p.gaps.length ? `<p class="pi-section-title">Information gaps (approved requirements)</p><ul class="pi-list rq-trail">${p.gaps.map(g => `<li><span>${pill('bad', 'Gap')} ${esc(g.expected)} <span class="pi-muted">· ${esc(g.reason ?? '')}</span><br><span class="pi-small">${esc(g.ruleTitle)}${g.requirement ? ` · “${esc(g.requirement.text)}” (${esc(g.requirement.source)})` : ''}</span></span></li>`).join('')}</ul>` : ''}
      ${p.observations.length ? `<details class="kg-fold"><summary>Observations (${p.observations.length}): not stated, not required by an approved requirement</summary><ul class="pi-list rq-trail">${p.observations.map(o => `<li><span>${esc(o.label)}: ${esc(o.note)}</span></li>`).join('')}</ul></details>` : ''}
      <p class="pi-section-title">IFC model</p>${p.elements.length ? p.elements.map(e => `<p class="pi-small">${pill('ok', 'Confirmed')} ${esc(e.name ?? e.globalId)} · ${esc(e.ifcClass ?? '')} · ${esc(e.model)} V${esc(e.versionNumber ?? '?')} <span class="pi-mono pi-muted">${esc(e.globalId)}</span>${e.hasGeometry ? '' : ' <span class="pi-text-warn">(no 3D geometry)</span>'}</p>`).join('')
        + `<div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-go-compare="${esc(p.key)}">${icon('eye', 15)} Compare and show in the model</button></div>`
        : `<p class="pi-small">${p.match ? `${p2(IFC, p.match.status)} ${esc(p.match.reason)}` : 'No IFC model in this project.'}</p>`}
      <p class="pi-section-title">Responsibility and delivery</p>${p.delivery.length ? p.delivery.map(d => `<dl class="pi-dl"><dt>Schedule document</dt><dd>${esc(d.docNumber ?? '—')}</dd><dt>Responsible</dt><dd>${d.responsible ? `${esc(d.responsible.role)} <span class="pi-muted">(${esc(d.responsible.status)})</span>` : '<span class="pi-text-warn">Contact not established</span>'}</dd>
        <dt>Deliverable</dt><dd>${d.deliverable ? `${esc(d.deliverable.id)} ${esc(d.deliverable.title ?? '')} <span class="pi-muted">${esc(d.deliverable.status ?? '')}</span>` : '—'}</dd><dt>Activities</dt><dd>${d.activities.map(a => `${esc(a.id)} ${esc(a.name)} · ${esc(a.gate ?? '')} prerequisite (validated link)${a.blocker ? ` · <span class="pi-muted">readiness: blocked by ${esc(d.docNumber)}${d.deliverable?.status ? ` (deliverable ${esc(d.deliverable.status)})` : ''}</span>` : ''}`).join('<br>') || '—'}</dd></dl>`).join('')
        : '<p class="pi-small pi-muted">No document number in the schedule: deliverables and responsibility are not linked. Contact not established.</p>'}
      <details class="kg-fold"><summary>Knowledge relationships (${p.knowledge.length})</summary><ul class="pi-list rq-trail">${p.knowledge.map(k => `<li><span><b>${esc(k.type.replace(/_/g, ' '))}</b> ${esc(k.object)}</span></li>`).join('')}</ul></details>
      <details class="kg-fold"><summary>Source evidence (${p.records.length} row${p.records.length > 1 ? 's' : ''})</summary>${p.records.map(r => `<div class="kg-ev"><div class="pi-small"><b>${esc(r.fileName)}</b> V${esc(r.version ?? '')} · ${esc(r.table)} · ${esc(r.ref)} <span class="pi-muted">· mapping ${esc(r.mappingStatus)} · type from ${esc(r.categorySource)}</span></div><blockquote class="pi-small">${Object.entries(r.original).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(' · ')}</blockquote></div>`).join('')}</details>
      ${d0?.docNumber && (p.gaps.length || p.conflicts.length) ? `<div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-draft-eq="${esc(d0.docNumber)}">${icon('mail', 15)} Draft information request</button></div>` : ''}` });
    el.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (b?.dataset.goCompare) { drawer.close(); st.tab = 'compare'; st.selected = b.dataset.goCompare; return render(); }
      if (b?.dataset.draftEq) {
        await openDraftEditor(drawer, b.dataset.draftEq);
        const ta = document.querySelector('.kg-draft-form [data-f="message"]');
        if (ta) ta.value += `\n\nEquipment ${p.identifier}:\n${[...p.gaps.map(g => `- ${g.expected} (${g.reason})`), ...p.conflicts.map(c => `- ${c.label}: conflicting values (${c.kind})`)].join('\n')}`;
      }
    });
  }

  // ---------------------------------------------------------------- gaps
  async function gapsTab() {
    const g = await piRequest('/intel/equipment/gaps');
    // The gap is EXPOSURE through a validated prerequisite; whether the activity is blocked is the readiness engine's
    // finding about the deliverable (e.g. not yet accepted), never inferred from the gap itself.
    const impact = d => (!d ? '—' : d.activities.length ? `${pill('warn', 'Potential downstream exposure')}<br>${d.activities.map(a => `${esc(a.id)} ${esc(a.name ?? '')} needs ${esc(d.docNumber)} (${esc(a.gate ?? 'prerequisite')}, validated link)${a.blocker ? `<br><span class="pi-muted">readiness: ${esc(a.id)} is blocked by ${esc(d.docNumber)}${d.deliverable?.status ? ` (deliverable ${esc(d.deliverable.status)})` : ''}, not by this gap alone</span>` : ''}`).join('<br>')}`
      : d.deliverable ? `Deliverable ${esc(d.deliverable.id)} · no validated activity link (no readiness effect)` : '<span class="pi-muted">no validated link: an information observation for readiness</span>');
    body.innerHTML = `<div class="kg-stats">${[['Confirmed gaps', g.confirmed.length], ['Insufficient evidence', g.insufficient.length], ['Observations', g.observations.length], ['Requirements awaiting a rule', g.unconfirmed.length]].map(([l, v]) => `<div class="rc-stat"><div><b>${v}</b><span>${esc(l)}</span></div></div>`).join('')}</div>
      ${panel({ title: `Confirmed information gaps (${g.confirmed.length})`, iconName: 'warning', bodyCls: 'flush', body: g.confirmed.length ? `<table class="pi-table"><thead><tr><th>Equipment</th><th>Missing or invalid</th><th>Requirement</th><th>Source</th><th>Responsible</th><th>Validation</th><th>Downstream impact</th><th>Recommended action</th></tr></thead><tbody>
        ${g.confirmed.map(x => `<tr class="rq-row" data-eqkey="${esc(x.key)}"><td><b>${esc(x.identifier)}</b><br><span class="pi-small pi-muted">${esc(x.category ?? '')}${x.combined ? ' · across linked schedules' : ''}</span></td><td class="pi-small">${esc(x.expected)}<br><span class="pi-muted">${esc(x.reason ?? '')}</span></td>
          <td class="pi-small">${x.requirement ? `“${esc(x.requirement.text)}”<br><span class="pi-muted">${esc(x.requirement.source)}</span>` : esc(x.ruleTitle)}</td><td class="pi-small">${esc(x.fileName)}<br><span class="pi-muted">${esc(x.ref)}</span></td>
          <td class="pi-small">${x.delivery?.responsible ? esc(x.delivery.responsible.role) : '<span class="pi-text-warn">Contact not established</span>'}</td><td class="pi-small">${pill('ok', 'Approved rule')} ${esc(x.rule)}${x.stale?.length ? `<br><span class="pi-text-warn">stale: ${esc(x.stale.join('; '))}</span>` : ''}</td>
          <td class="pi-small">${impact(x.delivery)}</td><td class="pi-small">Ask ${esc(x.delivery?.responsible?.role ?? 'the schedule author')} to state it in the next schedule revision</td></tr>`).join('')}</tbody></table>`
        : emptyState({ icon: 'check', title: 'No confirmed gap', text: g.required.length ? 'Every equipment record states what the approved requirements need.' : 'No approved equipment requirement yet: missing values are observations until a requirement makes them mandatory.' }) })}
      ${g.insufficient.length ? panel({ title: `Insufficient evidence (${g.insufficient.length})`, iconName: 'info', bodyCls: 'flush', body: `<table class="pi-table"><tbody>${g.insufficient.map(x => `<tr><td><b>${esc(x.identifier)}</b></td><td class="pi-small">${esc(x.expected)}</td><td class="pi-small">${esc(x.reason ?? '')}</td><td class="pi-small">${esc(x.fileName)}</td></tr>`).join('')}</tbody></table>` }) : ''}
      ${g.unconfirmed.length ? panel({ title: `Requirements without an approved rule (${g.unconfirmed.length})`, iconName: 'clipboard', body: `<ul class="pi-list rq-trail">${g.unconfirmed.map(u => `<li><span>“${esc(u.text)}” <span class="pi-muted">${esc(u.source)}</span><br><span class="pi-small">${esc(u.note)}</span></span></li>`).join('')}</ul>` }) : ''}
      <details class="kg-fold"><summary>Observations (${g.observations.length}): values not stated where no approved requirement asks for them, not compliance failures</summary><table class="pi-table"><tbody>${g.observations.map(o => `<tr><td><b>${esc(o.identifier)}</b></td><td>${esc(o.label)}</td><td class="pi-small">${esc(o.note)}</td><td class="pi-small">${esc(o.fileName)} · ${esc(o.ref)}</td></tr>`).join('')}</tbody></table></details>`;
  }

  // ---------------------------------------------------------------- schedule vs model
  async function compareTab() {
    const c = await piRequest('/intel/equipment/comparison');
    st.compare = c;
    if (!c.available) { body.innerHTML = emptyState({ icon: 'cube', title: 'Schedule vs model is unavailable', text: c.note }); return; }
    st.selected = c.rows.some(r => r.key === st.selected) ? st.selected : c.rows[0]?.key ?? null;
    body.innerHTML = `<div class="eq-cmp"><aside class="pi-panel"><header class="pi-panel-head"><h2>Confirmed matches (${c.rows.length})</h2></header><div class="pi-panel-body flush pi-panel-scroll"><ul class="kg-pick-list">${c.rows.map(r => {
      const bad = r.results.filter(x => ['conflict', 'missing_model', 'missing_schedule', 'incompatible_units'].includes(x.status)).length;
      return `<li><button type="button" class="kg-pick-item ${r.key === st.selected ? 'active' : ''}" data-cmp="${esc(r.key)}"><b>${esc(r.identifier)}</b> ${bad ? pill('bad', `${bad} discrepanc${bad > 1 ? 'ies' : 'y'}`) : pill('ok', 'consistent')}<br><span class="pi-small">${r.elements.map(e => `${esc(e.model)} ${esc(e.globalId)}`).join(', ')}${r.decisionState && r.decisionState !== 'valid' ? ` · ${esc(r.decisionState)}` : ''}</span></button></li>`; }).join('') || '<li class="pi-muted pi-small kg-empty">No confirmed match yet: confirm matches in Mapping &amp; Sources.</li>'}</ul></div></aside>
      <section class="pi-panel" data-eq="cmpdetail"><div class="pi-panel-body">${emptyState({ icon: 'search', title: 'Choose equipment' })}</div></section>
      <section class="pi-panel eq-viewer"><div class="pi-panel-body inv-viewer"></div></section></div>`;
    st.panel = mountViewerPanel(body.querySelector('.eq-viewer .inv-viewer'), { levels: true, levelsOpen: false, legend: false, footnote: false, compactTools: true });
    if (st.selected) void compareDetail(st.selected);
  }
  async function compareDetail(key) {
    st.selected = key; setUrl();
    for (const b of body.querySelectorAll('[data-cmp]')) b.classList.toggle('active', b.dataset.cmp === key);
    const r = st.compare.rows.find(x => x.key === key);
    const el = body.querySelector('[data-eq="cmpdetail"] .pi-panel-body');
    // a new piece of equipment: reset the previous view first
    const v = await st.panel?.ready;
    if (v) { st.panel.isolate('all'); st.panel.setHighlight(null); }
    el.innerHTML = `<h3 class="rq-h">${esc(r.identifier)} <span class="pi-small pi-muted">${r.elements.map(e => `${esc(e.model)} · ${esc(e.globalId)}`).join(' / ')}</span></h3>
      <p class="pi-small pi-muted">Source precedence: ${st.compare.precedence === 'not_established' ? 'not established: a disagreement is a discrepancy, neither source is assumed correct' : esc(st.compare.precedence)}.</p>
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-hl>${icon('eye', 15)} Highlight</button><button type="button" class="pi-btn pi-btn-sm" data-iso>${icon('filter', 15)} Isolate</button><button type="button" class="pi-btn pi-btn-sm" data-fly>${icon('zoom', 15)} Fly to</button></div>
      <table class="pi-table"><thead><tr><th>Property</th><th>Schedule (original)</th><th>Model (original)</th><th>Normalised</th><th>Status</th><th>Tolerance</th><th>Evidence</th></tr></thead><tbody>
      ${r.results.map(x => `<tr><td>${esc(x.label)}</td><td class="pi-small">${x.schedule ? `${esc(x.schedule.raw)} ${esc(x.schedule.unit ?? '')}` : '—'}<br><span class="pi-muted">${esc(x.record.fileName)}</span></td><td class="pi-small">${x.model?.raw !== undefined ? `${esc(x.model.raw)} ${esc(x.model.unit ?? '')}` : `<span class="pi-muted">${esc(x.model?.state ?? '—')}</span>`}<br><span class="pi-muted">${esc(x.element.model)} V${esc(x.element.versionNumber ?? '')}</span></td>
        <td class="pi-small">${x.normalised ? `${esc(x.normalised.schedule)}<br>${esc(x.normalised.model)}` : '—'}</td><td>${p2(CMP, x.status)}<br><span class="pi-small pi-muted">${esc(x.reason ?? '')}</span></td><td class="pi-small">${x.tolerance ? esc([x.tolerance.abs ? `±${x.tolerance.abs}` : '', x.tolerance.rel ? `±${x.tolerance.rel}%` : ''].filter(Boolean).join(' ')) : 'none'}</td>
        <td class="pi-small">${esc(x.record.ref)}${x.model?.source ? `<br><span class="pi-muted">${esc(x.model.source)}</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="pi-muted">No approved comparison applies: approve schedule ↔ model properties in Mapping &amp; Sources.</td></tr>'}</tbody></table>`;
    st.cmpEls = r.elements;
  }
  async function viewer(action) {
    const v = await st.panel?.ready;
    if (!v || !st.cmpEls?.length) return;
    const byCode = {}; for (const e of st.cmpEls) (byCode[e.model] ??= []).push(e.globalId);
    if (action === 'iso') { const codes = Object.keys(byCode); st.panel.isolate(codes.length === 1 ? codes[0] : 'all'); }
    st.panel.setHighlight(byCode, { label: `<b>${esc(st.compare.rows.find(r => r.key === st.selected)?.identifier ?? '')}</b> · confirmed IFC element${st.cmpEls.length > 1 ? 's' : ''}` });
    const shownCount = v.highlightCount?.() ?? st.cmpEls.length;
    if (shownCount < st.cmpEls.length) st.panel.setHighlight(byCode, { label: `${st.cmpEls.length - shownCount} of the confirmed elements have no 3D geometry (listed only)` });
    if (action === 'fly') { await v.select(st.cmpEls[0].model, st.cmpEls[0].globalId); v.zoomToSelected(); }
  }

  // ---------------------------------------------------------------- mapping & sources (administration)
  async function sourcesTab() {
    const [d, m, cfg, links, tpl] = await Promise.all([piRequest('/intel/equipment/documents'), piRequest('/intel/equipment/matches'), piRequest('/intel/equipment/comparison'), piRequest('/intel/equipment/links'), piRequest('/intel/equipment/templates')]);
    st.matches = m; st.cfg = cfg;
    const docs = d.documents.filter(x => x.current);
    st.doc ??= docs[0]?.docId ?? null;
    body.innerHTML = `<div class="eq-src">
      ${panel({ title: `Schedules (${docs.length})`, iconName: 'folder', bodyCls: 'flush', body: docs.length ? `<table class="pi-table"><thead><tr><th>Document</th><th>Version</th><th>Extraction</th><th>Tables and mappings</th><th>Changes</th></tr></thead><tbody>${docs.map(x => `<tr class="rq-row ${x.docId === st.doc ? 'active' : ''}" data-doc="${esc(x.docId)}">
        <td><b>${esc(x.fileName)}</b>${x.restricted ? ` ${pill('warn', 'restricted')}` : ''}<br><span class="pi-small pi-muted">${esc(x.docNumber ?? 'no document number')} · ${esc(x.format)}</span></td><td class="pi-small">V${esc(x.versionNumber ?? '')}<br><span class="pi-muted">${esc(fmtTime(x.processedAt))}</span></td>
        <td class="pi-small">${x.tables.length} table(s) · ${x.processing?.ms ?? '?'} ms${x.processing?.aiRequests ? ` · ${x.processing.aiRequests} AI request(s)` : ''}${x.limitations.length ? `<br><span class="pi-text-warn">${x.limitations.map(esc).join('<br>')}</span>` : ''}</td>
        <td class="pi-small">${x.tables.map(t => `${esc(t.name)} (${t.rows}) ${p2(MAP, t.mapping)}${t.via ? ` <span class="pi-muted">via ${esc(t.via)}</span>` : ''}`).join('<br>')}</td>
        <td class="pi-small">${x.changes ? `from V${esc(x.changes.fromNumber)}: +${x.changes.added.length} −${x.changes.removed.length} · ${x.changes.changed.length} changed · ${x.changes.newlyPopulated.length} newly stated${x.changes.mappingsToRevalidate.map(n => (x.tables.find(t => t.name === n)?.mapping === 'approved' ? `<br><span class="pi-text-ok">changed table "${esc(n)}": mapping approved again</span>` : `<br><span class="pi-text-warn">changed table "${esc(n)}": mapping to approve again</span>`)).join('')}${x.changes.awaitingMapping?.length ? `<br><span class="pi-muted">not compared until then: ${esc(x.changes.awaitingMapping.join(', '))}</span>` : ''}${x.changes.changed.length ? `<br>${x.changes.changed.map(c => `${esc(c.identifier)} ${esc(c.property.replace(/_/g, ' '))}: ${esc(c.from)} → ${esc(c.to)}`).join('<br>')}` : ''}${x.changes.newlyPopulated.length ? `<br><span class="pi-text-ok">newly stated: ${x.changes.newlyPopulated.map(c => `${esc(c.identifier)} ${esc(c.property.replace(/_/g, ' '))}`).join(', ')}</span>` : ''}${x.changes.added.length ? `<br>added: ${esc(x.changes.added.join(', '))}` : ''}${x.changes.removed.length ? `<br>removed: ${esc(x.changes.removed.join(', '))}` : ''}` : '—'}</td></tr>`).join('')}</tbody></table>`
        : emptyState({ icon: 'folder', title: 'No schedule read yet', text: d.candidates.length ? `${d.candidates.length} schedule(s) found in ACC: Read schedules.` : 'No document is classified as an equipment schedule in Project setup.' }) })}
      <div data-eq="mapping"></div>
      ${panel({ title: `Matching proposals (${m.matches.filter(x => !x.decision).length} to review)`, iconName: 'link', bodyCls: 'flush pi-panel-scroll', cls: 'eq-matches', body: m.matches.length ? `<table class="pi-table"><thead><tr><th>Equipment</th><th>Proposal</th><th>Candidates (evidence)</th><th>Decision</th></tr></thead><tbody>${m.matches.map(x => `<tr>
        <td><b>${esc(x.identifier)}</b><br><span class="pi-small pi-muted">${x.records.map(r => esc(r.fileName)).join(', ')}</span></td><td>${p2(IFC, x.status)} ${x.confidence ? `<span class="pi-small">${esc(x.confidence)}</span>` : ''}<br><span class="pi-small pi-muted">${esc(x.reason)}</span></td>
        <td class="pi-small">${x.candidates.map(c => `<label class="eq-cand">${st.canEdit && !x.decision ? `<input type="checkbox" data-cand="${esc(x.key)}" value="${esc(`${c.model}|${c.globalId}`)}" ${x.candidates.length === 1 ? 'checked' : ''}>` : ''} ${esc(c.name ?? '')} · ${esc(c.ifcClass)} · ${esc(c.model)} <span class="pi-mono pi-muted">${esc(c.globalId)}</span> <span class="pi-muted">(${esc(c.evidence.source)} "${esc(c.evidence.value)}")</span>${c.classCompatible ? '' : ' <span class="pi-text-warn">class not expected</span>'}</label>`).join('') || '—'}</td>
        <td>${x.decision ? `${p2(IFC, x.decision.status)} <span class="pi-small pi-muted">${esc(x.decision.by ?? '')}${x.decision.state && x.decision.state !== 'valid' ? ` · ${esc(x.decision.state)}` : ''}</span>${st.canEdit ? ` <button type="button" class="pi-link" data-mreset="${esc(x.key)}">reset</button>` : ''}`
          : st.canEdit && x.candidates.length ? `<button type="button" class="pi-btn pi-btn-sm" data-mconfirm="${esc(x.key)}">Confirm selected</button> <button type="button" class="pi-link" data-mreject="${esc(x.key)}">reject</button>` : ''}</td></tr>`).join('')}</tbody></table>
        ${m.unmatchedElements.length ? `<p class="pi-small kg-empty">IFC equipment without a schedule row: ${m.unmatchedElements.map(e => `${esc(e.tag ?? e.name)} (${esc(e.ifcClass)})`).join(', ')}</p>` : ''}` : emptyState({ icon: 'link', title: 'No proposal', text: m.models.length ? 'Approve column mappings first.' : 'No IFC model is processed for this project.' }) })}
      ${links.links.length ? panel({ title: `Same equipment in several documents (${links.links.length})`, iconName: 'link', bodyCls: 'flush', body: `<table class="pi-table"><tbody>${links.links.map(l => `<tr><td><b>${esc(l.identifier)}</b></td><td class="pi-small">${l.documents.map(x => `${esc(x.identifier)} · ${esc(x.fileName)}`).join('<br>')}</td><td class="pi-small">${esc(l.basis)}</td>
        <td>${l.decision ? p2(IFC, l.decision.status) : st.canEdit ? `<button type="button" class="pi-btn pi-btn-sm" data-link="${esc(l.key)}">Confirm same equipment</button>` : pill('warn', 'Proposed')}</td></tr>`).join('')}</tbody></table>` }) : ''}
      ${cfg.available ? panel({ title: 'Schedule ↔ model property comparisons', iconName: 'settings', bodyCls: 'flush', body: `<table class="pi-table"><thead><tr><th>Equipment property</th><th>IFC property</th><th>Tolerance</th><th>Status</th></tr></thead><tbody>${cfg.config.map(c => `<tr><td>${esc(c.property.replace(/_/g, ' '))}</td>
        <td class="pi-small">${c.target ? `${esc(c.target.pset)}.${esc(c.target.name)}` : `<span class="pi-text-warn">${esc(c.note ?? '')}</span><br>${(c.candidates ?? []).map(t => `${esc(t.pset)}.${esc(t.name)}`).join(', ')}`}</td><td class="pi-small">${c.tolerance ? esc(JSON.stringify(c.tolerance)) : 'none'}</td>
        <td>${c.status === 'approved' ? pill('ok', 'Approved') : st.canEdit && c.target ? `<button type="button" class="pi-btn pi-btn-sm" data-cmpok="${esc(c.property)}">Approve</button>` : p2(MAP, c.status)}</td></tr>`).join('')}</tbody></table>` }) : ''}
      ${tpl.templates.length || tpl.profiles.length ? panel({ title: 'Mapping templates and layout profiles', iconName: 'layers', body: `<ul class="pi-list rq-trail">${tpl.templates.map(t => `<li><span><b>${esc(t.name)}</b> ${pill('ok', 'template')} <span class="pi-small pi-muted">from ${esc(t.fromDoc ?? '')} · ${esc(t.by ?? '')}</span></span></li>`).join('')}${tpl.profiles.map(p => `<li><span><b>Record layout</b> ${p2(MAP, p.status)} <span class="pi-small pi-muted">${esc(p.id)}</span></span></li>`).join('')}</ul>` }) : ''}
    </div>`;
    if (st.doc) void mappingEditor(st.doc, st.table);
  }
  async function mappingEditor(docId, tableId) {
    const d = await piRequest(`/intel/equipment/documents/${encodeURIComponent(docId)}`);
    const cat = await (st.catalogue ??= piRequest('/intel/equipment/catalogue'));
    st.doc = docId; st.table = d.tables.some(t => t.id === tableId) ? tableId : d.tables[0]?.id ?? null;
    const t = d.tables.find(x => x.id === st.table);
    const el = body.querySelector('[data-eq="mapping"]');
    if (!t) { el.innerHTML = ''; return; }
    const chosen = c => t.mapping?.columns?.find(x => x.index === c.index)?.property ?? (c.status === 'proposed' ? c.proposal : null);
    el.innerHTML = panel({ title: `Column mapping · ${d.fileName}`, iconName: 'link', actions: d.tables.map(x => `<button type="button" class="pi-btn pi-btn-sm ${x.id === st.table ? 'pi-btn-primary' : ''}" data-tbl="${esc(x.id)}">${esc(x.name)}</button>`).join(''), body: `
      <p class="pi-small">${esc(t.location)} · ${t.rows} rows · numbers: ${esc(t.numberFormat ?? 'format not established')} · ${t.skippedHeaders ? `${t.skippedHeaders} repeated header(s) skipped · ` : ''}mapping ${p2(MAP, t.mapping?.status ?? 'none')}${t.mapping?.via ? ` via ${esc(t.mapping.via)}` : ''}${t.mapping?.by ? ` · ${esc(t.mapping.by)}` : ''}</p>
      ${t.mapping?.revalidation ? `<p class="pi-alert pi-tone-warn">${esc(t.mapping.revalidation)}</p>` : ''}
      ${t.ai ? `<p class="pi-alert pi-tone-info">AI proposal (${esc(t.ai.model ?? '')}): shown per column; not approved.${t.ai.rejected.length ? ` Rejected: ${esc(t.ai.rejected.join('; '))}` : ''}</p>` : ''}
      <table class="pi-table"><thead><tr><th>Column (original)</th><th>Unit</th><th>Samples</th><th>Proposal</th><th>Decision</th></tr></thead><tbody>${t.proposal.columns.map(c => { const a = t.ai?.columns.find(x => x.index === c.index); return `<tr><td><b>${esc(c.label)}</b></td><td class="pi-small">${esc(c.unitText ?? '—')}</td><td class="pi-small">${c.samples.map(esc).join(', ')}</td>
        <td class="pi-small">${p2({ proposed: ['info', 'Proposed'], ambiguous: ['warn', 'Ambiguous'], unmapped: ['unk', 'Unmapped'] }, c.status)} ${esc(c.proposal ?? '')}<br><span class="pi-muted">${esc(c.reason)}</span>${a ? `<br>AI: <b>${esc(a.property ?? 'none')}</b> (${esc(a.confidence)}) <span class="pi-muted">${esc(a.reason)}</span>` : ''}</td>
        <td>${st.canEdit ? `<select data-col="${c.index}"><option value="">— keep unmapped —</option>${cat.properties.map(p => `<option value="${esc(p.id)}" ${chosen(c) === p.id ? 'selected' : ''}>${esc(p.label)}${p.unit ? ` (${esc(p.unit)})` : ''}</option>`).join('')}</select>` : esc(chosen(c) ?? 'unmapped')}</td></tr>`; }).join('')}</tbody></table>
      ${st.canEdit ? `<div class="pi-actions"><label class="pi-small">Equipment type <select data-mcat><option value="">from the identifier / a type column</option>${cat.categories.map(x => `<option value="${esc(x.id)}" ${(t.mapping?.category ?? t.proposal.category.category) === x.id ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
        <label class="pi-small">Save as template <input data-mtpl placeholder="optional name"></label>
        <button type="button" class="pi-btn pi-btn-sm" data-mai ${String(st.ai).startsWith('off') ? 'disabled title="AI is off on this server"' : ''}>${icon('insights', 15)} AI proposal</button>
        <button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-mok>Approve mapping</button></div>
        <p class="pi-small pi-muted">Candidates are suggestions, never equivalences: motor output, electrical input, apparent power and capacities are different properties; supplier is not manufacturer. Unmapped columns are kept with every record.</p>` : ''}
      <details class="kg-fold"><summary>First rows (original values)</summary><table class="pi-table"><thead><tr>${t.header.map(h => `<th class="pi-small">${esc(h.label)}${h.unitText ? ` [${esc(h.unitText)}]` : ''}</th>`).join('')}</tr></thead><tbody>${t.sample.map(r => `<tr>${r.cells.map(c => `<td class="pi-small">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>` });
  }

  async function render() {
    for (const b of host.querySelectorAll('[data-eqtab]')) b.setAttribute('aria-pressed', String(b.dataset.eqtab === st.tab));
    setUrl();
    void actions();
    st.panel?.destroy?.(); st.panel = null;
    body.innerHTML = loadingState();
    try { await ({ register, gaps: gapsTab, compare: compareTab, sources: sourcesTab })[st.tab](); } catch (error) { if (!st.disposed) body.innerHTML = errorState(error); }
  }

  host.addEventListener('click', async event => {
    const t = event.target.closest('button, tr[data-eqkey], tr[data-doc]');
    if (!t) return;
    if (t.dataset.eqtab) { st.tab = t.dataset.eqtab; st.selected = null; return render(); }
    if (t.dataset.eqkey) return openProfile(t.dataset.eqkey);
    if (t.dataset.doc) { st.table = null; for (const r of body.querySelectorAll('tr[data-doc]')) r.classList.toggle('active', r.dataset.doc === t.dataset.doc); return mappingEditor(t.dataset.doc, null); }
    if (t.dataset.tbl) return mappingEditor(st.doc, t.dataset.tbl);
    if (t.dataset.cmp) return compareDetail(t.dataset.cmp);
    if (t.dataset.hl !== undefined) return viewer('hl');
    if (t.dataset.iso !== undefined) return viewer('iso');
    if (t.dataset.fly !== undefined) return viewer('fly');
    if (t.dataset.act === 'process') { if (await run(() => piRequest('/intel/equipment/process', { method: 'POST', body: {} }), t)) return render(); return; }
    if (t.dataset.mai !== undefined) { if (await run(() => piRequest(`/intel/equipment/mappings/${encodeURIComponent(st.doc)}/${st.table}/ai`, { method: 'POST', body: {} }), t)) return mappingEditor(st.doc, st.table); return; }
    if (t.dataset.mok !== undefined) {
      const columns = [...body.querySelectorAll('[data-col]')].map(s => ({ index: Number(s.dataset.col), property: s.value || null }));
      const payload = { columns, category: body.querySelector('[data-mcat]').value || null, typeColumn: null, template: body.querySelector('[data-mtpl]').value.trim() || undefined };
      if (await run(() => piRequest(`/intel/equipment/mappings/${encodeURIComponent(st.doc)}/${st.table}`, { method: 'PUT', body: payload }), t)) return sourcesTab();
      return;
    }
    if (t.dataset.mconfirm) {
      const elements = [...body.querySelectorAll(`[data-cand="${CSS.escape(t.dataset.mconfirm)}"]:checked`)].map(i => { const [model, globalId] = i.value.split('|'); return { model, globalId }; });
      if (await run(() => piRequest(`/intel/equipment/matches/${encodeURIComponent(t.dataset.mconfirm)}`, { method: 'PUT', body: { action: 'confirm', elements } }), t)) return sourcesTab();
      return;
    }
    if (t.dataset.mreject) { if (await run(() => piRequest(`/intel/equipment/matches/${encodeURIComponent(t.dataset.mreject)}`, { method: 'PUT', body: { action: 'reject' } }), t)) return sourcesTab(); return; }
    if (t.dataset.mreset) { if (await run(() => piRequest(`/intel/equipment/matches/${encodeURIComponent(t.dataset.mreset)}`, { method: 'PUT', body: { action: 'reset' } }), t)) return sourcesTab(); return; }
    if (t.dataset.link) { if (await run(() => piRequest(`/intel/equipment/links/${encodeURIComponent(t.dataset.link)}`, { method: 'PUT', body: { action: 'confirm' } }), t)) return sourcesTab(); return; }
    if (t.dataset.cmpok) { const c = st.cfg.config.find(x => x.property === t.dataset.cmpok); if (await run(() => piRequest(`/intel/equipment/comparison/${c.property}`, { method: 'PUT', body: { target: c.target, tolerance: c.tolerance, approve: true } }), t)) return sourcesTab(); }
  });
  host.addEventListener('change', e => { if (e.target.dataset.filter) { st.filters[e.target.dataset.filter] = e.target.value || undefined; void register(); } });
  host.addEventListener('input', e => { if (e.target.dataset.filter === 'q') { clearTimeout(st.qt); st.qt = setTimeout(() => { st.filters.q = e.target.value || undefined; void register().then(() => { const q = body.querySelector('[data-filter="q"]'); q?.focus(); q?.setSelectionRange(q.value.length, q.value.length); }); }, 250); } });
  void render();
  return { destroy() { st.disposed = true; drawer.close(); st.panel?.destroy?.(); } };
}
