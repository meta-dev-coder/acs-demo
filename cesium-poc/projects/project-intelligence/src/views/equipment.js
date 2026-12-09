/**
 * Equipment Intelligence (Phase 2.5.2; BIM Manager UX), a tab of Models & Documents: equipment schedules read into
 * records, validated against approved requirements, matched to IFC elements and compared with them.
 *
 *   Equipment Register   every piece of equipment: completeness, schedule source, model mapping; details in the shared modal
 *   Information Gaps     completeness per required parameter (grouped, not hundreds of rows): populated, missing, actual
 *                        zero, not applicable, unavailable and conflicting apart; a group opens its equipment
 *   Schedule vs Model    confirmed matches only: the comparison table first, the 3D viewer only on request, focused on the
 *                        exact confirmed element; with none confirmed, an explanation (no empty selector, no viewer)
 *   Mapping & sources    administration, a contextual action (and ?eqtab=sources): schedules, versions, column mappings,
 *                        matching proposals, comparisons. Its permissions are unchanged (the server decides).
 *
 * Performance: results are cached per project and permission scope and reused when switching tabs (no request, no
 * loading state); after a minute a tab shows the cached result at once and refreshes it in the background. Any change
 * made here clears the cache; the server keys its own results by the schedule and model versions. A response for an
 * earlier tab or another project is ignored. Nothing here changes a model or sends anything.
 */
import { piRequest } from '../ui/api.js';
import { esc, fmtTime, icon } from '../ui/dom.js';
import { createDrawer, emptyState, errorState, loadingState, panel, pill, segmented } from '../ui/components.js';
import { mountViewerPanel } from '../ui/viewerPanel.js';
import { createInvestigationModal } from '../ui/investigationModal.js';
import { openDraftEditor } from './knowledge.js';
import './views.css';

const TABS = [['register', 'Equipment Register'], ['gaps', 'Information Gaps'], ['compare', 'Schedule vs Model']];
const IFC = { confirmed: ['ok', 'Confirmed'], proposed: ['info', 'Suggested'], ambiguous: ['warn', 'Needs a choice'], unmatched: ['unk', 'Not in model'], rejected: ['unk', 'Rejected'], revalidate: ['warn', 'Revalidate'], 'no model': ['unk', 'No model'], 'mapping first': ['unk', 'Mapping first'] };
const CMP = { match: ['ok', 'Match'], equivalent: ['ok', 'Match · unit converted'], conflict: ['bad', 'Mismatch'], missing_schedule: ['warn', 'Missing in schedule'], missing_model: ['warn', 'Missing in model'], missing_both: ['unk', 'Not comparable · missing in both'],
  incompatible_units: ['warn', 'Not comparable · incompatible units'], mapping_unconfirmed: ['unk', 'Not comparable · mapping unconfirmed'], insufficient: ['unk', 'Not comparable · insufficient evidence'] };
const MAP = { approved: ['ok', 'Approved'], proposed: ['warn', 'Proposed'], none: ['unk', 'Not mapped'] };
const p2 = (map, k) => pill(...(map[k] ?? ['unk', String(k ?? '—').replace(/_/g, ' ')]));
const KEY_PROPS = ['airflow', 'water_flow', 'electrical_input_power', 'motor_output_power', 'heating_capacity', 'cooling_capacity', 'voltage', 'current', 'phase', 'external_static_pressure', 'pump_head', 'manufacturer', 'model_number', 'supplier', 'weight'];
const shown = p => (p.state === 'value' ? `${p.raw}${p.unitRaw ? ` ${p.unitRaw}` : ''}` : p.state === 'empty' ? `<span class="pi-muted">${esc(p.raw || 'blank')}</span>` : `<span class="pi-text-warn">${esc(p.raw ?? '')} · ${esc(String(p.state).replace(/_/g, ' '))}</span>`);

/** Authorised results by project · permission scope · path; reused across tab switches and remounts in the session. */
const CACHE = new Map();
const FRESH_MS = 60000;

export function mountEquipment({ host, app }) {
  const params = new URLSearchParams(location.search);
  const project = app?.project?.id ?? 'project', scope = app?.canConfigure ? 'rights' : 'read';
  const st = { tab: ['register', 'gaps', 'compare', 'sources'].includes(params.get('eqtab')) ? params.get('eqtab') : 'register', filters: {}, gapGroup: 'parameter', selected: params.get('eq') ?? null, panel: null, disposed: false, doc: null, table: null, seq: 0, refreshing: 0 };
  const drawer = createDrawer();
  host.innerHTML = `<div class="eq"><div class="eq-head"><span data-eq="tabs"></span><div class="pi-actions" data-eq="actions"></div></div><div class="eq-body"></div></div>`;
  const body = host.querySelector('.eq-body');
  const setUrl = () => { const p = new URLSearchParams(location.search); p.set('eqtab', st.tab); if (st.selected) p.set('eq', st.selected); else p.delete('eq'); history.replaceState(null, '', `?${p}`); };
  const run = async (fn, btn) => { if (btn) btn.disabled = true; try { await fn(); return true; } catch (error) { frontDrawer.open({ title: 'Not done', body: `<p class="pi-alert pi-tone-bad">${esc(error.message)}</p>` }); return false; } finally { if (btn) btn.disabled = false; } };

  // ---------------------------------------------------------------- cache (project + permission scope + path)
  const key = path => `${project}|${scope}|${path}`;
  const invalidate = () => { for (const k of [...CACHE.keys()]) if (k.startsWith(`${project}|`)) CACHE.delete(k); };
  /** Cached data now (fresh or not), else null; `get` fetches (deduplicated) and stores. */
  const peek = path => CACHE.get(key(path)) ?? null;
  function get(path) {
    const k = key(path), hit = CACHE.get(k);
    if (hit?.promise) return hit.promise;
    const promise = piRequest(path).then(data => { CACHE.set(k, { data, at: Date.now() }); return data; }).catch(error => { if (CACHE.get(k)?.promise === promise) CACHE.delete(k); throw error; });
    CACHE.set(k, { ...(hit ?? {}), promise });
    return promise;
  }
  /** Shows the cached result at once; a result older than a minute is refreshed in the background (small indicator). */
  async function load(path, draw) {
    const seq = st.seq, hit = peek(path);
    if (hit?.data) {
      draw(hit.data);
      if (Date.now() - hit.at > FRESH_MS) {
        refreshing(+1);
        try { const data = await get(path); if (!st.disposed && seq === st.seq && JSON.stringify(data) !== JSON.stringify(hit.data)) draw(data); } catch { /* the cached result stays visible */ } finally { refreshing(-1); }
      }
      return;
    }
    body.innerHTML = skeleton();
    try { const data = await get(path); if (!st.disposed && seq === st.seq) draw(data); }
    catch (error) { if (!st.disposed && seq === st.seq) body.innerHTML = `${errorState(error)}<div class="pi-actions eq-retry"><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-retry>${icon('sync', 14)} Retry</button></div>`; }
  }
  const skeleton = () => `<div class="eq-skel" aria-busy="true" aria-label="Loading">${'<div class="eq-skel-row"></div>'.repeat(6)}<p class="pi-small pi-muted">Reading the equipment schedules and models…</p></div>`;
  function refreshing(d) { st.refreshing = Math.max(0, st.refreshing + d); const el = host.querySelector('[data-eq="refresh"]'); if (el) el.hidden = !st.refreshing; }

  // the draft editor and the mapping view in front of the modal: the modal steps aside and comes back
  const frontDrawer = { ...drawer, open: o => { st.modal?.hide(); return drawer.open({ ...o, onClosed: () => { o.onClosed?.(); st.modal?.show(); } }); }, close: () => drawer.close() };
  function showModal({ head, body: html, foot = '' }) {
    if (!st.modal) st.modal = createInvestigationModal({ label: 'Equipment investigation', onClose: () => { dropPanel(); if (st.tab !== 'compare') { st.selected = null; setUrl(); } }, onClick: e => { if (e.target.closest('[data-mclose]')) { st.modal.close(); return; } void onClick(e); } });
    st.modal.render({ head, tabs: '', foot });
    st.modal.body(html);
    if (!st.modal.isOpen) st.modal.open();
  }
  function dropPanel() { const p0 = st.panel; st.panel = null; if (p0) { void p0.ready?.then(v => v?.setLayers?.(null)).catch(() => {}); p0.destroy?.(); } }

  async function actions() {
    const hit = peek('/intel/equipment/documents');
    const d = hit?.data && Date.now() - hit.at < FRESH_MS ? hit.data : await get('/intel/equipment/documents').catch(() => null);
    if (st.disposed) return;
    st.canEdit = d?.canEdit; st.ai = d?.ai ?? 'off';
    const pending = d ? d.candidates.filter(c => !c.processed).length : 0;
    host.querySelector('[data-eq="actions"]').innerHTML = `<span class="eq-refresh pi-small pi-muted" data-eq="refresh" ${st.refreshing ? '' : 'hidden'}>${icon('sync', 13)} Refreshing…</span>
      <button type="button" class="pi-btn pi-btn-sm ${st.tab === 'sources' ? 'pi-btn-primary' : ''}" data-eqmap title="Schedules, versions, column mappings, matching proposals and comparisons">${icon('link', 15)} Mapping &amp; sources</button>
      ${d?.canEdit ? `<button type="button" class="pi-btn pi-btn-sm ${pending ? 'pi-btn-primary' : ''}" data-act="process">${icon('sync', 15)} Read schedules${pending ? ` (${pending} new)` : ''}</button>` : ''}`;
  }

  // ---------------------------------------------------------------- register
  function drawRegister(d) {
    st.register = d.equipment;
    const f = st.filters, eqs = d.equipment;
    const done = e => (e.mapping === 'approved' ? (e.completeness === 100 ? 'complete' : 'partial') : 'unknown');
    const rows = eqs.filter(e => (!f.q || `${e.identifier} ${e.description ?? ''} ${e.system ?? ''} ${e.location ?? ''}`.toLowerCase().includes(f.q.toLowerCase())) && (!f.category || e.category === f.category) && (!f.system || e.system === f.system)
      && (!f.ifc || e.ifc === f.ifc) && (!f.missing || (f.missing === 'yes' ? e.gaps > 0 : !e.gaps)) && (!f.done || done(e) === f.done));
    const opt = (k, vals, label, lab = v => v) => `<select data-filter="${k}" aria-label="${label}"><option value="">${label}</option>${[...new Set(vals.filter(Boolean))].sort().map(v => `<option value="${esc(v)}" ${f[k] === v ? 'selected' : ''}>${esc(lab(v))}</option>`).join('')}</select>`;
    const n = k => eqs.filter(e => e.ifc === k).length;
    body.innerHTML = `<div class="rq-kpis">${[['Equipment', eqs.length, ''], ['Schedules', new Set(eqs.flatMap(e => e.sources)).size, ''], ['Confirmed model matches', d.models ? n('confirmed') : 'no model', n('confirmed') ? 'ok' : ''], ['Suggested matches (not confirmed)', n('proposed') + n('ambiguous'), n('proposed') + n('ambiguous') ? 'warn' : ''], ['With confirmed information gaps', eqs.filter(e => e.gaps).length, eqs.some(e => e.gaps) ? 'bad' : '']]
        .map(([l, v, t]) => `<div class="ws-kpi ${v ? t : ''}"><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
      <section class="pi-panel rq-reg"><header class="pi-panel-head rq-reg-head"><h2>Equipment Register <span class="pi-muted pi-small">${rows.length} of ${eqs.length}</span></h2>
        <div class="pi-filterbar"><input class="pi-input eq-q" data-filter="q" value="${esc(f.q ?? '')}" placeholder="Search tag, description, system" aria-label="Search equipment">${opt('category', eqs.map(e => e.category), 'All equipment types')}${opt('system', eqs.map(e => e.system), 'All systems')}
          ${opt('missing', ['yes', 'no'], 'Missing parameters: any', v => (v === 'yes' ? 'With missing parameters' : 'No missing parameters'))}${opt('done', eqs.map(done), 'Completeness: any', v => ({ complete: 'All mapped fields stated', partial: 'Partly stated', unknown: 'Mapping not approved' }[v]))}${opt('ifc', eqs.map(e => e.ifc), 'Model mapping: any', v => IFC[v]?.[1] ?? v)}</div></header>
      <div class="pi-panel-body flush">${rows.length ? `<table class="pi-table rq-table"><thead><tr><th>Equipment</th><th>Name / type</th><th>System / location</th><th>Information completeness</th><th>Schedule source</th><th>Model mapping</th><th>Information gaps</th><th></th></tr></thead><tbody>
        ${rows.map(e => `<tr class="rq-row" data-eqkey="${esc(e.key)}" tabindex="0"><td><b>${esc(e.identifier ?? '(no identifier)')}</b>${e.spellings?.length > 1 ? `<br><span class="pi-small pi-muted">also ${esc(e.spellings.filter(x => x !== e.identifier).join(', '))}</span>` : ''}</td>
          <td class="pi-small">${esc(e.description ?? '')}<br><span class="pi-muted">${esc(e.category ?? 'type not established')}</span></td><td class="pi-small">${esc([e.system, e.location].filter(Boolean).join(' · ') || '—')}</td>
          <td>${e.mapping === 'approved' ? `<div class="eq-bar"><i style="width:${e.completeness ?? 0}%"></i></div><span class="pi-small">${e.completeness ?? 0}% of mapped fields stated</span>` : pill('unk', 'Mapping not approved')}</td>
          <td class="pi-small">${e.sources.map(esc).join('<br>')}</td><td>${p2(IFC, e.ifc)}</td>
          <td class="pi-small">${e.gaps ? pill('bad', `${e.gaps} gap${e.gaps > 1 ? 's' : ''}`) : ''} ${e.observations ? pill('unk', `${e.observations} observation${e.observations > 1 ? 's' : ''}`) : ''}${!e.gaps && !e.observations ? '<span class="pi-muted">none</span>' : ''}</td>
          <td><button type="button" class="pi-btn pi-btn-sm" data-eqkey="${esc(e.key)}">View</button></td></tr>`).join('')}</tbody></table>`
        : eqs.length ? emptyState({ icon: 'filter', title: 'No equipment matches these filters' }) : emptyState({ icon: 'cube', title: 'No equipment schedule has been read', text: 'Equipment appears here once the project\'s equipment schedules (documents classified as equipment schedule in Project setup) are read and their column mappings approved. Nothing is inferred from the models alone.' })}</div></section>`;
    if (st.selected && st.tab === 'register' && rows.some(e => e.key === st.selected) && !st.modal?.isOpen) void openProfile(st.selected);
  }

  /** One piece of equipment in the shared investigation modal (no 3D viewer unless the comparison is opened). */
  async function openProfile(key) {
    st.selected = key; setUrl();
    const reg = st.register?.find(e => e.key === key);
    showModal({ head: `<span class="ws-ic">${icon('cube', 20)}</span><div class="im-title"><b>${esc(reg?.identifier ?? key)}</b><span class="pi-small pi-muted">Equipment</span></div><button type="button" class="pi-icon-btn" data-mclose aria-label="Close">${icon('close')}</button>`, body: loadingState() });
    let p;
    try { p = await get(`/intel/equipment/equipment/${encodeURIComponent(key)}`); } catch (error) { st.modal.body(errorState(error)); return; }
    if (st.disposed || st.selected !== key || !st.modal?.isOpen) return;
    const props = [...new Set(p.records.flatMap(r => Object.keys(r.props)))].sort((a, b) => (KEY_PROPS.indexOf(a) + 1 || 99) - (KEY_PROPS.indexOf(b) + 1 || 99));
    const top = props.filter(k => KEY_PROPS.includes(k)).slice(0, 8), rest = props.filter(k => !top.includes(k));
    const cell = (r, k) => (r.props[k] ? shown(r.props[k]) : '<span class="pi-muted">no column</span>');
    const propTable = ks => `<table class="pi-table im-table"><thead><tr><th>Parameter</th>${p.records.map(r => `<th class="pi-small">${esc(r.fileName)}<br><span class="pi-muted">${esc(r.ref)}</span></th>`).join('')}</tr></thead><tbody>${ks.map(k => `<tr><td>${esc(p.records.find(r => r.props[k])?.props[k].label ?? k)}</td>${p.records.map(r => `<td class="pi-small">${cell(r, k)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const d0 = p.delivery[0];
    st.modal.render({ head: `<span class="ws-ic ${p.gaps.length || p.conflicts.length ? 'warn' : ''}">${icon('cube', 20)}</span><div class="im-title"><b>${esc(p.identifier)}</b><span class="pi-small pi-muted">${esc(p.category ?? 'type not established')}${p.system ? ` · ${esc(p.system)}` : ''}${p.location ? ` · ${esc(p.location)}` : ''}</span></div>${p.gaps.length ? pill('bad', `${p.gaps.length} gap${p.gaps.length > 1 ? 's' : ''}`) : ''}<button type="button" class="pi-icon-btn" data-mclose aria-label="Close">${icon('close')}</button>`, tabs: '',
      foot: `<span class="im-acts">${p.elements.length ? `<button type="button" class="pi-btn pi-btn-sm" data-go-compare="${esc(p.key)}">${icon('eye', 15)} Compare with the model</button>` : ''}${d0?.docNumber && (p.gaps.length || p.conflicts.length) ? `<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-draft-eq="${esc(d0.docNumber)}">${icon('mail', 15)} Draft information request</button>` : ''}</span>` });
    st.modal.body(`<div class="pi-alert ${p.gaps.length || p.conflicts.length ? 'pi-tone-warn' : 'pi-tone-info'} pi-small"><b>Next action:</b> ${esc(p.nextAction)}</div>
      <p class="pi-section-title">Technical parameters</p>${top.length ? propTable(top) : '<p class="pi-small pi-muted">No key parameter is mapped.</p>'}
      ${rest.length ? `<details class="kg-fold"><summary>All mapped parameters (${props.length})</summary>${propTable(rest)}</details>` : ''}
      ${p.crossDocument.separate.map(x => `<p class="pi-small pi-muted">${icon('info', 13)} ${esc(x.note)}</p>`).join('')}
      ${p.conflicts.length ? `<p class="pi-section-title">Conflicting values (${p.conflicts.length})</p><ul class="pi-list rq-trail">${p.conflicts.map(c => `<li><span>${pill('bad', c.kind)} <b>${esc(c.label)}</b>: ${c.values ? c.values.map(v => `${esc(v.raw)} ${esc(v.unit ?? '')} (${esc(v.fileName)})`).join(' vs ') : `schedule ${esc(c.schedule?.raw ?? '—')} ${esc(c.schedule?.unit ?? '')} vs model ${esc(c.model?.raw ?? '—')} ${esc(c.model?.unit ?? '')}`} <span class="pi-muted">${esc(c.reason ?? '')}</span></span></li>`).join('')}</ul>
        <p class="pi-small pi-muted">${p.precedence === 'not_established' ? 'Source precedence is not established by the project: neither source is assumed correct.' : `By an authorised decision the ${esc(p.precedence)} takes precedence.`}</p>` : ''}
      ${p.gaps.length ? `<p class="pi-section-title">Information gaps (approved requirements)</p><ul class="pi-list rq-trail">${p.gaps.map(g => `<li><span>${pill('bad', 'Gap')} ${esc(g.expected)} <span class="pi-muted">· ${esc(g.reason ?? '')}</span><br><span class="pi-small">${esc(g.ruleTitle)}${g.requirement ? ` · “${esc(g.requirement.text)}” (${esc(g.requirement.source)})` : ''}</span></span></li>`).join('')}</ul>` : ''}
      ${p.observations.length ? `<details class="kg-fold"><summary>Observations (${p.observations.length}): not stated, not required by an approved requirement</summary><ul class="pi-list rq-trail">${p.observations.map(o => `<li><span>${esc(o.label)}: ${esc(o.note)}</span></li>`).join('')}</ul></details>` : ''}
      <div class="im-hist-grid"><section><p class="pi-section-title">Model references</p>${p.elements.length ? p.elements.map(e => `<p class="pi-small">${pill('ok', 'Confirmed')} ${esc(e.name ?? e.globalId)} · ${esc(e.ifcClass ?? '')} · ${esc(e.model)} V${esc(e.versionNumber ?? '?')} <span class="pi-mono pi-muted">${esc(e.globalId)}</span>${e.hasGeometry ? '' : ' <span class="pi-text-warn">(no 3D geometry)</span>'}</p>`).join('')
        : `<p class="pi-small">${p.match ? `${p2(IFC, p.match.status)} ${esc(p.match.reason)}` : 'No IFC model in this project.'}</p><p class="pi-small pi-muted">A suggested match is not a confirmed one: it is used for nothing until an authorised user confirms it.</p>`}</section>
      <section><p class="pi-section-title">Responsibility and delivery</p>${p.delivery.length ? p.delivery.map(d => `<dl class="pi-dl pi-dl-tight"><dt>Schedule document</dt><dd>${esc(d.docNumber ?? '—')}</dd><dt>Responsible</dt><dd>${d.responsible ? esc(d.responsible.role) : '<span class="pi-text-warn">not established</span>'}</dd><dt>Deliverable</dt><dd>${d.deliverable ? `${esc(d.deliverable.id)} ${esc(d.deliverable.title ?? '')} <span class="pi-muted">${esc(d.deliverable.status ?? '')}</span>` : '—'}</dd><dt>Activities</dt><dd>${d.activities.map(a => `${esc(a.id)} ${esc(a.name ?? '')}`).join('<br>') || '—'}</dd></dl>`).join('')
        : '<p class="pi-small pi-muted">No document number in the schedule: deliverables and responsibility are not linked. Contact not established.</p>'}</section></div>
      <details class="kg-fold"><summary>Knowledge relationships (${p.knowledge.length})</summary><ul class="pi-list rq-trail">${p.knowledge.map(k => `<li><span><b>${esc(k.type.replace(/_/g, ' '))}</b> ${esc(k.object)}</span></li>`).join('') || '<li class="pi-muted pi-small">none</li>'}</ul></details>
      <details class="kg-fold"><summary>Source evidence (${p.records.length} row${p.records.length > 1 ? 's' : ''})</summary>${p.records.map(r => `<div class="kg-ev"><div class="pi-small"><b>${esc(r.fileName)}</b> V${esc(r.version ?? '')} · ${esc(r.table)} · ${esc(r.ref)}</div></div>`).join('')}</details>`);
    st.profile = p;
  }

  // ---------------------------------------------------------------- information gaps (grouped)
  function drawGaps(g) {
    st.gapData = g;
    const cov = g.coverage ?? [];
    const by = {
      parameter: null,
      category: x => x.category ?? 'type not established',
      source: x => x.fileName ?? 'not recorded',
      responsible: x => x.delivery?.responsible?.role ?? 'Responsible not established',
    };
    const groups = st.gapGroup === 'parameter' ? null : Object.entries(g.confirmed.reduce((m, x) => { const k = by[st.gapGroup](x); (m[k] ??= []).push(x); return m; }, {})).sort((a, b) => b[1].length - a[1].length);
    const pct = c => (c.applicable ? Math.round((c.populated / c.applicable) * 100) : null);
    body.innerHTML = `<div class="rq-kpis">${[['Confirmed gaps', g.confirmed.length, 'bad'], ['Required parameters', cov.length, ''], ['Insufficient evidence', g.insufficient.length, 'warn'], ['Requirements awaiting a rule', g.unconfirmed.length, ''], ['Observations (not required)', g.observations.length, '']].map(([l, v, t]) => `<div class="ws-kpi ${v ? t : ''}"><span>${esc(l)}</span><b>${v}</b></div>`).join('')}</div>
      <section class="pi-panel rq-reg"><header class="pi-panel-head rq-reg-head"><h2>Information gaps</h2>${segmented([['parameter', 'By missing parameter'], ['category', 'By equipment type'], ['source', 'By source schedule'], ['responsible', 'By responsible role']], st.gapGroup, 'data-gapgroup')}
        <span class="pi-small pi-muted">Only approved equipment requirements make a missing value a gap. A blank, an actual zero, “N/A” and “TBC” are counted apart; nothing is resolved automatically.</span></header>
      <div class="pi-panel-body flush">${st.gapGroup === 'parameter' ? (cov.length ? `<table class="pi-table rq-table"><thead><tr><th>Required parameter</th><th class="num">Applicable equipment</th><th class="num">Populated</th><th class="num">Missing</th><th class="num">Actual zero</th><th class="num">N/A</th><th class="num">Unavailable (TBC)</th><th class="num">Conflicting</th><th>Completeness</th><th>Source</th><th></th></tr></thead><tbody>
          ${cov.map(c => `<tr class="rq-row" data-gapprop="${esc(c.property)}" tabindex="0"><td><b>${esc(c.label)}</b><br><span class="pi-small pi-muted">rule ${esc(c.rules.join(', '))}</span></td><td class="num">${c.applicable}</td><td class="num">${c.populated}</td><td class="num">${c.missing ? `<b class="pi-text-bad">${c.missing}</b>` : 0}</td><td class="num">${c.zero}</td><td class="num">${c.notApplicable}</td><td class="num">${c.unavailable}</td><td class="num">${c.conflicting ? `<b class="pi-text-warn">${c.conflicting}</b>` : 0}</td>
            <td>${pct(c) === null ? '<span class="pi-muted">—</span>' : `<div class="eq-bar"><i style="width:${pct(c)}%"></i></div><span class="pi-small">${esc(c.label)}: ${c.populated} of ${c.applicable} populated (${pct(c)}%)</span>`}</td><td class="pi-small">${c.sources.map(esc).join('<br>')}</td><td><button type="button" class="pi-btn pi-btn-sm" data-gapprop="${esc(c.property)}">View</button></td></tr>`).join('')}</tbody></table>`
          : emptyState({ icon: 'check', title: 'No required equipment parameter', text: g.unconfirmed.length ? 'Equipment requirements exist but none has an approved rule yet: missing values are observations until a rule is approved.' : 'No approved equipment requirement: missing values are observations, not gaps.' }))
        : groups.length ? `<table class="pi-table rq-table"><thead><tr><th>${esc({ category: 'Equipment type', source: 'Source schedule', responsible: 'Responsible role' }[st.gapGroup])}</th><th class="num">Equipment with gaps</th><th>Missing parameters</th><th></th></tr></thead><tbody>${groups.map(([k, xs]) => `<tr class="rq-row" data-gapkey="${esc(k)}" tabindex="0"><td><b>${esc(k)}</b></td><td class="num">${xs.length}</td><td class="pi-small">${esc([...new Set(xs.flatMap(x => (x.missing ?? []).map(m => m.label)))].join(', ') || '—')}</td><td><button type="button" class="pi-btn pi-btn-sm" data-gapkey="${esc(k)}">View</button></td></tr>`).join('')}</tbody></table>`
          : emptyState({ icon: 'check', title: 'No confirmed information gap', text: 'Every equipment record states what the approved requirements need.' })}
        ${g.insufficient.length ? `<details class="kg-fold"><summary>Insufficient evidence (${g.insufficient.length})</summary><ul class="pi-list rq-trail">${g.insufficient.map(x => `<li><span><b>${esc(x.identifier)}</b> ${esc(x.reason ?? '')}</span></li>`).join('')}</ul></details>` : ''}
        ${g.unconfirmed.length ? `<details class="kg-fold"><summary>Requirements without an approved rule (${g.unconfirmed.length})</summary><ul class="pi-list rq-trail">${g.unconfirmed.map(u => `<li><span>“${esc(u.text)}” <span class="pi-muted">${esc(u.source)}</span><br><span class="pi-small">${esc(u.note)}</span></span></li>`).join('')}</ul></details>` : ''}
        ${g.observations.length ? `<details class="kg-fold"><summary>Observations (${g.observations.length}): values not stated where no approved requirement asks for them, not compliance failures</summary><ul class="pi-list rq-trail">${g.observations.slice(0, 200).map(o => `<li><span><b>${esc(o.identifier)}</b> ${esc(o.label)}: ${esc(o.note)}</span></li>`).join('')}</ul></details>` : ''}</div></section>`;
  }
  /** A gap group in the modal: which information, which equipment, who provides it, who needs it, what work it could affect. */
  function openGapGroup({ property = null, key = null }) {
    const g = st.gapData, c = property ? (g.coverage ?? []).find(x => x.property === property) : null;
    const items = g.confirmed.filter(x => (property ? (x.missing ?? []).some(m => m.property === property) : ({ category: y => y.category ?? 'type not established', source: y => y.fileName ?? 'not recorded', responsible: y => y.delivery?.responsible?.role ?? 'Responsible not established' }[st.gapGroup])(x) === key));
    const providers = [...new Set(items.map(x => x.delivery?.responsible?.role).filter(Boolean))], receivers = [...new Set(items.flatMap(x => x.requirement ? [x.requirement.source] : []))];
    const acts = [...new Map(items.flatMap(x => x.delivery?.activities ?? []).map(a => [a.id, a])).values()];
    showModal({ head: `<span class="ws-ic bad">${icon('warning', 20)}</span><div class="im-title"><b>${esc(c ? `${c.label}: ${c.populated} of ${c.applicable} populated` : key)}</b><span class="pi-small pi-muted">Information gap · ${items.length} equipment</span></div><button type="button" class="pi-icon-btn" data-mclose aria-label="Close">${icon('close')}</button>`,
      body: `${c ? `<div class="im-facts">${[['Applicable equipment', c.applicable], ['Populated', c.populated], ['Missing value', c.missing], ['Actual zero', c.zero], ['Not applicable (N/A)', c.notApplicable], ['Unavailable (TBC)', c.unavailable], ['Conflicting', c.conflicting], ['Mapping unconfirmed', c.unconfirmed]].map(([k, v]) => `<div><span>${esc(k)}</span><b>${v}</b></div>`).join('')}</div>` : ''}
        <dl class="ws-qa im-qa"><dt>Which information is missing</dt><dd>${esc(c ? c.label : [...new Set(items.flatMap(x => (x.missing ?? []).map(m => m.label)))].join(', '))}${c ? ` · required by ${esc(c.rules.join(', '))}` : ''}</dd>
          <dt>Who is expected to provide it</dt><dd>${providers.length ? esc(providers.join(', ')) : '<span class="pi-text-warn">Not established: no schedule document number links it to a responsible party.</span>'}</dd>
          <dt>Which discipline needs it</dt><dd>${receivers.length ? esc(receivers.join('; ')) : '<span class="pi-muted">not established by the documents</span>'}</dd>
          <dt>Engineering work that could be affected</dt><dd>${acts.length ? acts.map(a => `${esc(a.id)} ${esc(a.name ?? '')}${a.blocker ? ' (blocked in readiness)' : ''}`).join('<br>') : '<span class="pi-muted">No validated link to construction or engineering work: no consequence is inferred.</span>'}</dd>
          <dt>Unconfirmed dependencies</dt><dd class="pi-small pi-muted">Dependencies that are documented but not confirmed by an authorised engineer are not treated as mandatory here.</dd></dl>
        <table class="pi-table im-table"><thead><tr><th>Equipment</th><th>Missing or invalid</th><th>What each schedule states</th><th>Source</th><th>Responsible</th></tr></thead><tbody>
        ${items.map(x => `<tr><td><button type="button" class="pi-link" data-eqkey="${esc(x.key)}"><b>${esc(x.identifier)}</b></button><br><span class="pi-small pi-muted">${esc(x.category ?? '')}</span></td><td class="pi-small">${esc(x.expected ?? '')}</td>
          <td class="pi-small">${(x.missing ?? []).filter(m => !property || m.property === property).map(m => m.written.map(w => `${esc(w.fileName)}: ${w.raw ? `“${esc(w.raw)}”` : ''} <span class="pi-muted">${esc(String(w.state).replace(/_/g, ' '))}</span>`).join('<br>')).join('<br>') || '—'}</td>
          <td class="pi-small">${esc(x.fileName)}<br><span class="pi-muted">${esc(x.ref ?? '')}</span></td><td class="pi-small">${x.delivery?.responsible ? esc(x.delivery.responsible.role) : '<span class="pi-text-warn">not established</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="pi-muted">No equipment with a confirmed gap for this parameter.</td></tr>'}</tbody></table>
        <p class="pi-small pi-muted">The denominators come from the equipment the approved rule applies to. A count that differs from another document's count (for example a schedule PDF's own total) is not reconciled automatically.</p>` });
  }

  // ---------------------------------------------------------------- schedule vs model
  function drawCompare(c) {
    st.compare = c;
    if (!c.available) { body.innerHTML = emptyState({ icon: 'cube', title: 'Schedule vs model is unavailable', text: c.note }); return; }
    if (!c.rows.length) {
      body.innerHTML = `${emptyState({ icon: 'link', title: 'No confirmed equipment matches.', text: `A comparison needs equipment schedule records mapped to IFC elements and confirmed by an authorised user.${c.scheduleRecords === 0 ? ' No equipment schedule has been read for this project yet.' : ''}${c.suggested ? ` ${c.suggested} suggested match${c.suggested === 1 ? '' : 'es'} await${c.suggested === 1 ? 's' : ''} review: a suggestion is not a confirmed match.` : ''}` })}
        <div class="pi-actions ws-empty-acts"><button type="button" class="pi-btn pi-btn-sm ${st.canEdit ? 'pi-btn-primary' : ''}" data-eqmap>${icon('link', 14)} ${st.canEdit ? 'Review equipment mappings' : 'View mapping evidence'}</button></div>`;
      return;
    }
    st.selected = c.rows.some(r => r.key === st.selected) ? st.selected : c.rows[0].key;
    const q = (st.cmpQ ?? '').toLowerCase();
    const list = c.rows.filter(r => !q || r.identifier.toLowerCase().includes(q));
    const bad = r => r.results.filter(x => ['conflict', 'missing_model', 'missing_schedule', 'incompatible_units'].includes(x.status)).length;
    body.innerHTML = `<section class="pi-panel rq-reg"><header class="pi-panel-head rq-reg-head"><h2>Schedule vs Model <span class="pi-muted pi-small">${c.rows.length} confirmed match${c.rows.length === 1 ? '' : 'es'}${c.suggested ? ` · ${c.suggested} suggested, not confirmed` : ''}</span></h2>
        <div class="pi-filterbar"><input class="pi-input" data-cmpq value="${esc(st.cmpQ ?? '')}" placeholder="Search equipment" aria-label="Search confirmed equipment"><select data-cmpsel aria-label="Equipment">${list.map(r => `<option value="${esc(r.key)}" ${r.key === st.selected ? 'selected' : ''}>${esc(r.identifier)} · ${bad(r) ? `${bad(r)} discrepanc${bad(r) > 1 ? 'ies' : 'y'}` : 'consistent'}</option>`).join('')}</select></div></header>
      <div class="pi-panel-body" data-eq="cmpdetail"></div></section>
      <section class="pi-panel eq-viewer" data-eq="viewer" hidden><div class="pi-panel-body"><div class="inv-viewer"></div><div class="ws-vbar"><span class="pi-small pi-muted" data-eq="vlabel"></span><span class="ws-vbtns"><button type="button" class="pi-btn pi-btn-sm" data-vfit>Fit selected</button><button type="button" class="pi-btn pi-btn-sm" data-viso>Isolate</button><button type="button" class="pi-btn pi-btn-sm" data-vrestore>Restore visibility</button><button type="button" class="pi-btn pi-btn-sm" data-vhide>Hide model</button></span></div></div></section>`;
    compareDetail(st.selected);
  }
  function compareDetail(key) {
    st.selected = key; setUrl();
    const r = st.compare.rows.find(x => x.key === key);
    const el = body.querySelector('[data-eq="cmpdetail"]');
    if (!r || !el) return;
    el.innerHTML = `<div class="eq-cmp-head"><h3 class="rq-h">${esc(r.identifier)}</h3><span class="pi-small pi-muted">${r.elements.map(e => `${esc(e.model)} · <span class="pi-mono">${esc(e.globalId)}</span>`).join(' / ')}</span>
        <button type="button" class="pi-btn pi-btn-sm" data-eqshow>${icon('cube', 15)} Show in model</button></div>
      <p class="pi-small pi-muted">Source precedence: ${st.compare.precedence === 'not_established' ? 'not established: a disagreement is a discrepancy, neither source is assumed correct' : esc(st.compare.precedence)}. Tolerances are only those approved in Mapping &amp; sources; none is invented.</p>
      <table class="pi-table rq-table"><thead><tr><th>Parameter</th><th>Schedule value</th><th>IFC model value</th><th>Unit</th><th>Comparison result</th><th>Tolerance</th><th>Source reference</th></tr></thead><tbody>
      ${r.results.map(x => `<tr><td>${esc(x.label)}</td><td class="pi-small">${x.schedule ? esc(x.schedule.raw) : '—'}</td><td class="pi-small">${x.model?.raw !== undefined && x.model?.raw !== null ? esc(x.model.raw) : '—'}</td>
        <td class="pi-small">${esc([x.schedule?.unit, x.model?.unit].filter(Boolean).filter((u, i, a) => a.indexOf(u) === i).join(' / ') || '—')}${x.normalised ? `<br><span class="pi-muted">${esc(x.normalised.schedule)} ↔ ${esc(x.normalised.model)}</span>` : ''}</td>
        <td>${p2(CMP, x.status)}${x.reason ? `<br><span class="pi-small pi-muted">${esc(x.reason)}</span>` : ''}</td><td class="pi-small">${x.tolerance ? esc([x.tolerance.abs !== undefined ? `±${x.tolerance.abs}` : null, x.tolerance.rel !== undefined ? `±${x.tolerance.rel * 100}%` : null].filter(Boolean).join(' ') || JSON.stringify(x.tolerance)) : '<span class="pi-muted">none approved</span>'}</td>
        <td class="pi-small">${esc(x.record?.fileName ?? '')}${x.record?.ref ? ` · ${esc(x.record.ref)}` : ''}${x.model?.source ? `<br><span class="pi-muted">${esc(x.model.source)}</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="pi-muted">No approved comparison applies: approve schedule ↔ model properties in Mapping &amp; sources.</td></tr>'}</tbody></table>`;
    if (st.panel) void viewerShow();
  }
  /** The viewer only on request, focused on exactly the confirmed elements (model, version, GlobalId). */
  async function viewerShow() {
    const box = body.querySelector('[data-eq="viewer"]');
    const r = st.compare?.rows.find(x => x.key === st.selected);
    if (!box || !r) return;
    box.hidden = false;
    if (!st.panel) { st.panel = mountViewerPanel(box.querySelector('.inv-viewer'), { levels: false, legend: false, footnote: false, compactTools: true }); requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); }
    const v = await st.panel.ready;
    if (!v || st.disposed || !st.panel) return;
    const byCode = {}; for (const e of r.elements) (byCode[e.model] ??= []).push(e.globalId);
    st.panel.setHighlight(byCode, { label: `<b>${esc(r.identifier)}</b> · confirmed IFC element${r.elements.length > 1 ? 's' : ''}` });
    v.setLayers?.([{ key: 'equipment', color: '#2563eb', byCode }], { isolate: false, dim: true });
    const n = v.highlightCount?.() ?? r.elements.length;
    const label = body.querySelector('[data-eq="vlabel"]');
    if (label) label.textContent = n < r.elements.length ? `${r.elements.length - n} of the confirmed elements have no 3D geometry (listed only)` : `${esc(r.identifier)}: ${n} confirmed element${n === 1 ? '' : 's'} highlighted`;
    const b = await v.boxOf?.(byCode);
    if (b) await v.flyToBox(b); else if (r.elements[0]) { await v.select(r.elements[0].model, r.elements[0].globalId); v.zoomToSelected(); }
  }

  // ---------------------------------------------------------------- mapping & sources (administration)
  async function sourcesTab() {
    const [d, m, cfg, links, tpl] = await Promise.all([piRequest('/intel/equipment/documents'), piRequest('/intel/equipment/matches'), piRequest('/intel/equipment/comparison?config=1'), piRequest('/intel/equipment/links'), piRequest('/intel/equipment/templates')]);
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
    st.seq += 1;
    host.querySelector('[data-eq="tabs"]').innerHTML = st.tab === 'sources' ? `<button type="button" class="pi-btn pi-btn-sm" data-eqtab="register">${icon('arrow', 14)} Back to equipment</button> <b class="eq-src-title">Mapping &amp; sources</b>` : segmented(TABS, st.tab, 'data-eqtab');
    setUrl();
    void actions();
    dropPanel();
    if (st.tab === 'sources') { body.innerHTML = skeleton(); try { await sourcesTab(); } catch (error) { if (!st.disposed) body.innerHTML = errorState(error); } return; }
    const path = { register: '/intel/equipment/register', gaps: '/intel/equipment/gaps', compare: '/intel/equipment/comparison' }[st.tab];
    const draw = { register: drawRegister, gaps: drawGaps, compare: drawCompare }[st.tab];
    if (st.tab === 'compare') { const docs = peek('/intel/equipment/documents')?.data ?? await get('/intel/equipment/documents').catch(() => null); st.canEdit = docs?.canEdit; }
    await load(path, draw);
  }

  async function onClick(event) {
    const t = event.target.closest('button, tr[data-eqkey], tr[data-doc], tr[data-gapprop], tr[data-gapkey]');
    if (!t || st.disposed) return;
    if (t.dataset.eqtab) { if (t.dataset.eqtab === st.tab) return; st.tab = t.dataset.eqtab; st.selected = null; return render(); }
    if (t.dataset.eqmap !== undefined) { st.modal?.close(); st.tab = 'sources'; return render(); }
    if (t.dataset.retry !== undefined) return render();
    if (t.dataset.eqkey) return openProfile(t.dataset.eqkey);
    if (t.dataset.gapgroup) { st.gapGroup = t.dataset.gapgroup; return drawGaps(st.gapData); }
    if (t.dataset.gapprop) return openGapGroup({ property: t.dataset.gapprop });
    if (t.dataset.gapkey) return openGapGroup({ key: t.dataset.gapkey });
    if (t.dataset.goCompare) { st.modal?.close(); st.tab = 'compare'; st.selected = t.dataset.goCompare; st.showModel = true; await render(); return viewerShow(); }
    if (t.dataset.draftEq) {
      const p = st.profile;
      await openDraftEditor(frontDrawer, t.dataset.draftEq);
      const ta = document.querySelector('.kg-draft-form [data-f="message"]');
      if (ta && p) ta.value += `\n\nEquipment ${p.identifier}:\n${[...p.gaps.map(g => `- ${g.expected} (${g.reason})`), ...p.conflicts.map(c => `- ${c.label}: conflicting values (${c.kind})`)].join('\n')}`;
      return;
    }
    if (t.dataset.eqshow !== undefined) return viewerShow();
    if (t.dataset.vhide !== undefined) { dropPanel(); const box = body.querySelector('[data-eq="viewer"]'); if (box) box.hidden = true; return; }
    if (t.dataset.vfit !== undefined) return viewerShow();
    if (t.dataset.viso !== undefined) { const v = await st.panel?.ready; v?.setIsolate?.(true); return; }
    if (t.dataset.vrestore !== undefined) { const v = await st.panel?.ready; v?.setIsolate?.(false); st.panel?.isolate('all'); return viewerShow(); }
    if (t.dataset.doc) { st.table = null; for (const r of body.querySelectorAll('tr[data-doc]')) r.classList.toggle('active', r.dataset.doc === t.dataset.doc); return mappingEditor(t.dataset.doc, null); }
    if (t.dataset.tbl) return mappingEditor(st.doc, t.dataset.tbl);
    if (t.dataset.act === 'process') { if (await run(() => piRequest('/intel/equipment/process', { method: 'POST', body: {} }), t)) { invalidate(); return render(); } return; }
    if (t.dataset.mai !== undefined) { if (await run(() => piRequest(`/intel/equipment/mappings/${encodeURIComponent(st.doc)}/${st.table}/ai`, { method: 'POST', body: {} }), t)) { invalidate(); return mappingEditor(st.doc, st.table); } return; }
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
    if (t.dataset.mreject) { if (await run(() => piRequest(`/intel/equipment/matches/${encodeURIComponent(t.dataset.mreject)}`, { method: 'PUT', body: { action: 'reject' } }), t)) { invalidate(); return sourcesTab(); } return; }
    if (t.dataset.mreset) { if (await run(() => piRequest(`/intel/equipment/matches/${encodeURIComponent(t.dataset.mreset)}`, { method: 'PUT', body: { action: 'reset' } }), t)) { invalidate(); return sourcesTab(); } return; }
    if (t.dataset.link) { if (await run(() => piRequest(`/intel/equipment/links/${encodeURIComponent(t.dataset.link)}`, { method: 'PUT', body: { action: 'confirm' } }), t)) { invalidate(); return sourcesTab(); } return; }
    if (t.dataset.cmpok) { const c = st.cfg.config.find(x => x.property === t.dataset.cmpok); if (await run(() => piRequest(`/intel/equipment/comparison/${c.property}`, { method: 'PUT', body: { target: c.target, tolerance: c.tolerance, approve: true } }), t)) return sourcesTab(); }
  }
  host.addEventListener('click', e => { void onClick(e); });
  host.addEventListener('change', e => {
    if (st.disposed) return;
    if (e.target.dataset.filter && e.target.dataset.filter !== 'q') { st.filters[e.target.dataset.filter] = e.target.value || undefined; drawRegister(peek('/intel/equipment/register')?.data ?? { equipment: [] }); }
    if (e.target.matches('[data-cmpsel]')) { compareDetail(e.target.value); }
  });
  host.addEventListener('input', e => {
    if (st.disposed) return;
    if (e.target.dataset.filter === 'q') { clearTimeout(st.qt); st.qt = setTimeout(() => { st.filters.q = e.target.value || undefined; drawRegister(peek('/intel/equipment/register')?.data ?? { equipment: [] }); const q = body.querySelector('[data-filter="q"]'); q?.focus(); q?.setSelectionRange(q.value.length, q.value.length); }, 200); }
    if (e.target.matches('[data-cmpq]')) { clearTimeout(st.qt); st.qt = setTimeout(() => { st.cmpQ = e.target.value; drawCompare(st.compare); const q = body.querySelector('[data-cmpq]'); q?.focus(); q?.setSelectionRange(q.value.length, q.value.length); }, 200); }
  });
  host.addEventListener('keydown', e => { const r = e.target.closest('tr[data-eqkey], tr[data-gapprop], tr[data-gapkey]'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); } });
  void render();
  return {
    destroy() { st.disposed = true; drawer.close(); st.modal?.close(); dropPanel(); },
    /** Models & Documents keeps this tab mounted while another tab is shown: release the shared viewer meanwhile. */
    hide() { st.modal?.close(); dropPanel(); const box = body.querySelector('[data-eq="viewer"]'); if (box) box.hidden = true; },
    show() { if (st.tab !== 'sources') void render(); },
  };
}
