/**
 * Requirement Intelligence (Phase 2.5.1): the project's specification requirements, the rules that check them, their
 * results on the project's models, and the run history.
 *
 *   Requirements        extracted statements with source evidence, type, validation capability and review status
 *   Rule Library        rules with versions, a visual editor (no JSON), property mappings, preview, review and approval
 *   Validation Results  latest official result per APPROVED rule; failed elements highlighted in the model viewer
 *   Run History         every run (official and preview), model and rule versions, timing, changes from the previous run
 * Only approved rules give official results; previews are labelled as such. Nothing here changes a model.
 */
import { piRequest } from '../ui/api.js';
import { esc, fmtTime, icon } from '../ui/dom.js';
import { createDrawer, emptyState, errorState, loadingState, panel, pill, subtabs } from '../ui/components.js';
import { mountViewerPanel } from '../ui/viewerPanel.js';
import './views.css';

const TABS = [['requirements', 'Requirements', 'clipboard'], ['rules', 'Rule Library', 'settings'], ['results', 'Validation Results', 'check'], ['history', 'Run History', 'history']];
const CAP = { automatic: ['ok', 'Automatically checkable'], after_property_mapping: ['info', 'After property mapping'], after_applicability_clarification: ['warn', 'After applicability clarification'],
  requires_additional_model_data: ['warn', 'Needs more model data'], specialised_capability: ['unk', 'Specialised capability'], manual_review: ['unk', 'Manual review'], not_applicable_to_models: ['unk', 'Not applicable to the models'],
  unsupported: ['bad', 'Unsupported'], not_a_requirement: ['unk', 'Not a requirement'] };
const TYPE = { mandatory: ['bad', 'Mandatory'], recommendation: ['info', 'Recommendation'], guidance: ['unk', 'Guidance'], example: ['unk', 'Example'], definition: ['unk', 'Definition'] };
const RULE = { draft: ['unk', 'Draft'], pending_review: ['warn', 'Pending review'], approved: ['ok', 'Approved'], rejected: ['bad', 'Rejected'], superseded: ['unk', 'Superseded'], requires_revalidation: ['warn', 'Requires revalidation'] };
const RES = { pass: ['ok', 'Pass'], fail: ['bad', 'Fail'], insufficient: ['warn', 'Insufficient evidence'], not_applicable: ['unk', 'Not applicable'], error: ['bad', 'Execution error'], no_applicable_elements: ['unk', 'No applicable elements'], no_selected_elements: ['unk', 'No elements selected'], no_models_in_scope: ['unk', 'No models in scope'] };
const p2 = (map, k) => pill(...(map[k] ?? ['unk', String(k ?? '—').replace(/_/g, ' ')]));
const OPS = { exists: 'exists', not_empty: 'is not empty', equals: 'equals', not_equals: 'does not equal', in: 'is one of', not_in: 'is none of', gt: '>', gte: '≥', lt: '<', lte: '≤', range: 'is within', unique: 'is unique', pattern: 'matches pattern', has_classification: 'has classification', has_material: 'has material', entity_type: 'is entity type', data_type: 'has data type' };
const COND_OPS = ['equals', 'not_equals', 'in', 'not_in', 'exists', 'not_exists', 'not_empty', 'gt', 'gte', 'lt', 'lte', 'pattern', 'has_material', 'has_classification'];
const UNITS = ['', 'mm', 'cm', 'm', 'm2', 'm3', 'W', 'kW', 'A', 'V', 'kV', 'l/s', 'm3/h', 'Pa', 'kPa', 'kg', 's', 'min', 'h'];
const ATTRS = ['Name', 'LongName', 'ObjectType', 'Tag', 'Description', 'PredefinedType'];

/** "instance:Pset.Prop" style keys ↔ rule targets. */
const keyOf = t => (!t ? '' : t.kind === 'equipment' ? `eq:${t.property}` : t.kind === 'property' ? `${t.level}:${t.pset}.${t.name}` : t.kind === 'attribute' ? `attr:${t.name}` : t.kind === 'mapping' ? `map:${t.mapping}` : t.kind);
function targetOf(key) {
  if (key.startsWith('eq:')) return { kind: 'equipment', property: key.slice(3) };
  const m = /^(instance|type|any):([^.]+)\.(.+)$/.exec(key);
  if (m) return { kind: 'property', level: m[1], pset: m[2], name: m[3] };
  if (key.startsWith('attr:')) return { kind: 'attribute', name: key.slice(5) };
  if (key.startsWith('map:')) return { kind: 'mapping', mapping: key.slice(4) };
  return { kind: key };
}
const targetLabel = t => (!t ? '' : t.kind === 'equipment' ? `schedule: ${t.property.replace(/_/g, ' ')}` : t.kind === 'property' ? `${t.pset}.${t.name}${t.level !== 'any' ? ` (${t.level})` : ''}` : t.kind === 'attribute' ? `IFC ${t.name}` : t.kind === 'mapping' ? `mapping “${t.mapping}”` : t.kind);
const checkText = c => `${targetLabel(c.target)} ${OPS[c.operator] ?? c.operator}${c.value !== undefined ? ` ${c.value}` : ''}${c.values ? ` [${c.values.join(', ')}]` : ''}${c.min !== undefined || c.max !== undefined ? ` ${c.min ?? '−∞'}…${c.max ?? '∞'}` : ''}${c.unit ? ` ${c.unit}` : ''}${c.system ? ` ${c.system}` : ''}${c.pattern ? ` /${c.pattern}/` : ''}${c.uniqueScope ? ` per ${c.uniqueScope}` : ''}`;
/** The element's current value as stored: an empty text is shown as such, a missing property as "none". */
const shownValue = r => r.actual ?? (/empty value/.test(r.reason ?? '') ? '(empty text)' : r.result === 'pass' || r.result === 'not_applicable' ? '—' : 'none (property missing)');
const condText = c => (!c ? 'all selected elements' : c.all ? c.all.map(condText).join(' AND ') : c.any ? `(${c.any.map(condText).join(' OR ')})` : `${targetLabel(c.target)} ${OPS[c.operator] ?? c.operator.replace('_', ' ')}${c.value !== undefined ? ` ${c.value}` : ''}${c.values ? ` [${c.values.join(', ')}]` : ''}`);

export function mountRequirements({ host, app }) {
  const params = new URLSearchParams(location.search);
  const st = { tab: TABS.some(t => t[0] === params.get('tab')) ? params.get('tab') : 'requirements', filters: {}, rule: params.get('rule') ?? null, disposed: false, panel: null, poll: null };
  const drawer = createDrawer();
  host.innerHTML = `<section class="pi-page rq">
    <header class="pi-pagehead"><div><h1>Requirement Intelligence</h1><div class="pi-pagehead-meta">${esc(app.project?.name ?? '')} · specification requirements, the rules that check them and their results on the project's models</div></div>
      <div class="pi-actions" data-rq="actions"></div></header>
    ${subtabs(TABS, st.tab)}<div class="rq-body"></div></section>`;
  const body = host.querySelector('.rq-body');
  const setUrl = () => { const p = new URLSearchParams(location.search); p.set('tab', st.tab); if (st.rule) p.set('rule', st.rule); else p.delete('rule'); history.replaceState(null, '', `?${p}`); };
  const fail = e => `<p class="pi-alert pi-tone-bad">${esc(e.message)}</p>`;
  const run = async (fn, btn) => { if (btn) btn.disabled = true; try { await fn(); return true; } catch (error) { drawer.open({ title: 'Not done', body: fail(error) }); return false; } finally { if (btn) btn.disabled = false; } };

  async function actions() {
    const [docs, meta] = await Promise.all([piRequest('/intel/requirements/documents').catch(() => null), piRequest('/intel/requirements/metadata').catch(() => null)]);
    st.canEdit = docs?.canEdit; st.ai = docs?.ai ?? 'off';
    const running = meta?.models?.some(m => m.state === 'running');
    const ready = meta?.models?.filter(m => m.state === 'ready').length ?? 0, total = meta?.models?.length ?? 0;
    const actionsEl = host.querySelector('[data-rq="actions"]');
    if (!actionsEl || st.disposed) return; // the view was closed while loading
    actionsEl.innerHTML = docs?.canEdit ? `<button type="button" class="pi-btn pi-btn-sm" data-act="extract">${icon('sync', 15)} Read specifications (${docs.candidates.length})</button>
      <button type="button" class="pi-btn pi-btn-sm" data-act="metadata" ${running ? 'disabled' : ''} title="Types, materials, classifications and units, read from the cached IFC without reconverting">${icon('layers', 15)} Model metadata ${running ? `(extracting… ${meta.models.filter(m => m.state === 'running').map(m => `${m.code} ${m.progress ?? 0}%`).join(', ')})` : `${ready}/${total}`}</button>
      <button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-act="run">${icon('check', 15)} Run approved rules</button>` : '<span class="pi-small pi-muted">Read-only: changes need project administrator rights.</span>';
    clearTimeout(st.poll);
    if (running && !st.disposed) st.poll = setTimeout(() => void actions(), 3000);
  }

  // ---------------------------------------------------------------- requirements
  async function requirements() {
    const d = await piRequest('/intel/requirements/list');
    st.reqs = d.requirements;
    const f = st.filters;
    const opt = (k, vals, label) => `<label class="pi-field rq-filter">${label}<select data-filter="${k}"><option value="">All</option>${[...new Set(vals.filter(Boolean))].sort().map(v => `<option ${f[k] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
    const rows = d.requirements.filter(r => (!f.discipline || (r.disciplines ?? []).includes(f.discipline)) && (!f.source || r.fileName === f.source) && (!f.capability || (CAP[r.capability]?.[1] ?? r.capability) === f.capability)
      && (!f.status || (r.reviewStatus ?? 'unreviewed') === f.status) && (!f.type || r.statementType === f.type));
    const mand = d.requirements.filter(r => r.statementType === 'mandatory');
    body.innerHTML = `<div class="kg-stats">${[['Mandatory requirements', mand.length], ['Automatically checkable', mand.filter(r => r.capability === 'automatic').length], ['Need mapping or clarification', mand.filter(r => ['after_property_mapping', 'after_applicability_clarification', 'requires_additional_model_data'].includes(r.capability)).length],
      ['Manual or specialised', mand.filter(r => ['manual_review', 'specialised_capability'].includes(r.capability)).length], ['Conflicts', d.conflicts.length]].map(([l, v]) => `<div class="rc-stat"><div><b>${v}</b><span>${esc(l)}</span></div></div>`).join('')}</div>
      <div class="rq-filters">${opt('type', d.requirements.map(r => r.statementType), 'Type')}${opt('discipline', d.requirements.flatMap(r => r.disciplines ?? []), 'Discipline')}${opt('source', d.requirements.map(r => r.fileName), 'Source')}
        ${opt('capability', d.requirements.map(r => CAP[r.capability]?.[1] ?? r.capability), 'Validation')}${opt('status', d.requirements.map(r => r.reviewStatus ?? 'unreviewed'), 'Review')}</div>
      ${d.conflicts.length ? `<div class="pi-alert pi-tone-warn">${icon('warning', 15)} ${d.conflicts.map(c => `${esc(c.note)} ${c.requirements.map(x => esc(x.restricted ? 'restricted' : `${x.value} (${x.fileName}, ${x.location})`)).join(' · ')}`).join('<br>')}</div>` : ''}
      ${d.changed.length ? `<div class="pi-alert pi-tone-info">${icon('history', 15)} ${d.changed.length} requirement(s) changed in a newer document version; their approved rules are flagged for revalidation.</div>` : ''}
      ${panel({ title: `Requirements (${rows.length})`, iconName: 'clipboard', bodyCls: 'flush pi-panel-scroll', cls: 'rq-list', body: rows.length ? `<table class="pi-table"><thead><tr><th>Requirement</th><th>Source</th><th>Type</th><th>Validation</th><th>Applies to</th><th>Review</th><th>Rules</th></tr></thead><tbody>
        ${rows.map(r => `<tr class="rq-row" data-req="${esc(r.id)}"><td><div class="pi-cell-2"><span>${esc(r.restricted && !r.text ? 'Restricted requirement' : r.title)}</span><small class="pi-muted">${esc(r.clause ? `${r.clause} · ` : '')}${esc(r.id)}</small></div></td>
          <td class="pi-small">${esc(r.fileName ?? '—')}<br><span class="pi-muted">${esc(r.location ?? '')}</span></td><td>${p2(TYPE, r.statementType)}</td><td>${p2(CAP, r.capability)}</td>
          <td class="pi-small">${esc((r.entities ?? []).join(', ') || '—')}</td><td class="pi-small">${esc(r.reviewStatus ?? 'unreviewed')}</td><td class="pi-small">${(r.rules ?? []).map(x => `${esc(x.id)} ${p2(RULE, x.status)}`).join('<br>') || '—'}</td></tr>`).join('')}</tbody></table>`
        : emptyState({ icon: 'clipboard', title: 'No requirements yet', text: 'Read the project\'s specifications (documents classified as specification in Project setup).' }) })}`;
  }
  function openRequirement(id) {
    const r = st.reqs.find(x => x.id === id);
    if (!r) return;
    const el = drawer.open({ title: r.restricted && !r.text ? 'Restricted requirement' : r.title, subtitle: `${r.id} · ${r.fileName ?? ''}`, width: 640, body: r.restricted && !r.text ? '<p class="pi-alert pi-tone-warn">This requirement comes from a restricted document.</p>' : `
      <p>${p2(TYPE, r.statementType)} ${p2(CAP, r.capability)}</p><p class="pi-small pi-muted">${esc(r.capabilityBasis ?? '')}</p>
      <div class="kg-ev"><div class="pi-small"><b>${esc(r.fileName)}</b> · ${esc(r.location)} <span class="pi-muted">· ${esc(r.method)} · version ${esc(r.docVersion ?? '')}</span></div><blockquote>${esc(r.excerpt)}</blockquote></div>
      ${r.previousText ? `<p class="pi-small"><b>Changed from:</b> <span class="pi-muted">${esc(r.previousText)}</span></p>` : ''}
      <dl class="pi-dl"><dt>Applies to</dt><dd>${esc((r.entities ?? []).join(', ') || '—')}</dd><dt>Information</dt><dd>${esc(r.information ?? '—')}</dd><dt>Criteria</dt><dd>${esc(r.criteria ?? '—')}</dd><dt>Unit</dt><dd>${esc(r.unit ?? '—')}</dd><dt>Discipline</dt><dd>${esc((r.disciplines ?? []).join(', ') || '—')}</dd><dt>Responsible</dt><dd>${esc(r.responsibleRole ?? 'Not established')}</dd></dl>
      ${r.definitionRefs?.length ? `<p class="pi-small"><b>Definitions in the document</b></p>${r.definitionRefs.map(d => `<blockquote>${esc(d.text)}</blockquote>`).join('')}` : ''}
      ${st.canEdit ? `<div class="pi-actions">${r.statementType === 'mandatory' ? `<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-draft="${esc(r.id)}" ${String(st.ai).startsWith('off') ? 'disabled title="AI drafting is off on this server"' : ''}>${icon('insights', 15)} Draft rule with AI</button><button type="button" class="pi-btn pi-btn-sm" data-manual="${esc(r.id)}">Create rule by hand</button>` : ''}
        ${r.statementType === 'mandatory' ? `<select data-capability="${esc(r.id)}" title="Correct the validation capability (needs a basis)"><option value="">Validation capability…</option>${Object.entries(CAP).filter(([k]) => k !== 'not_a_requirement').map(([k, [, l]]) => `<option value="${k}" ${k === r.capability ? 'disabled' : ''}>${esc(l)}</option>`).join('')}</select>` : ''}
        <select data-review="${esc(r.id)}"><option value="">Review…</option><option value="confirmed">Confirm requirement</option><option value="not_applicable">Not applicable</option><option value="rejected">Reject (not a requirement)</option></select></div>` : ''}` });
    el.addEventListener('click', e => onClick(e));
    el.addEventListener('change', e => onChange(e));
  }

  // ---------------------------------------------------------------- rule library
  async function rules() {
    const [d, cat, audit, eqCat] = await Promise.all([piRequest('/intel/requirements/rules'), piRequest('/intel/requirements/catalogue'), piRequest('/intel/requirements/audit').catch(() => ({ audit: [] })), piRequest('/intel/equipment/catalogue').catch(() => null)]);
    st.rules = d.rules; st.catalogue = cat; st.mappings = d.mappings; st.audit = audit.audit; st.eqCatalogue = eqCat;
    st.rule ??= d.rules[0]?.id ?? null;
    body.innerHTML = `<div class="rq-lib"><aside class="pi-panel rq-rule-list"><header class="pi-panel-head"><h2>Rules (${d.rules.length})</h2>${st.canEdit ? '<button type="button" class="pi-btn pi-btn-sm" data-new-rule>New rule</button>' : ''}</header>
      <div class="pi-panel-body flush pi-panel-scroll"><ul class="kg-pick-list">${d.rules.map(r => { const l = r.versions[0]; return `<li><button type="button" class="kg-pick-item ${r.id === st.rule ? 'active' : ''}" data-rule="${esc(r.id)}"><b>${esc(r.id)}</b> v${l.version} ${p2(RULE, l.status)}<br><span class="pi-small">${esc(l.title)}</span></button></li>`; }).join('') || '<li class="pi-muted pi-small kg-empty">No rules yet.</li>'}</ul>
      <p class="pi-section-title kg-pick-h">Property mappings (${d.mappings.length})</p><ul class="pi-list rq-maps">${d.mappings.map(m => `<li><span><b>${esc(m.label)}</b> <span class="pi-muted">(${esc(m.id)})</span><br><span class="pi-small">${m.sources.map(s => `${s.models?.length ? `${esc(s.models.join(', '))}: ` : ''}${esc(targetLabel(s.target))}`).join('; ')}</span></span></li>`).join('')}</ul>
      ${st.canEdit ? '<div class="pi-actions kg-empty"><button type="button" class="pi-btn pi-btn-sm" data-new-mapping>New property mapping</button></div>' : ''}</div></aside>
      <div class="rq-editor" data-rq="editor">${st.rule ? '' : emptyState({ icon: 'settings', title: 'Choose or create a rule' })}</div></div>`;
    if (st.rule) editor(st.rules.find(r => r.id === st.rule)?.versions[0]);
  }
  function targetSelect(name, cur, { forCondition = false } = {}) {
    if (st.mode === 'equipment') {
      const opts = [['', '— choose —'], ...(st.eqCatalogue?.properties ?? []).filter(p => p.id !== 'identifier').map(p => [`eq:${p.id}`, `${p.label}${p.unit ? ` (${p.unit})` : ''}`])];
      if (cur && !opts.some(o => o[0] === cur)) opts.push([cur, cur]);
      return `<select data-${name}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    }
    const props = new Map();
    for (const m of st.catalogue.models) for (const p of m.properties) {
      if (p.level !== 'quantity') props.set(`${p.level}:${p.pset}.${p.name}`, `${p.pset}.${p.name} (${p.level} only)`);
      props.set(`any:${p.pset}.${p.name}`, `${p.pset}.${p.name} (instance or type)`);
    }
    const opts = [['', '— choose —'], ...[...props].sort((a, b) => a[0].localeCompare(b[0])), ...ATTRS.map(a => [`attr:${a}`, `IFC attribute ${a}`]), ...st.mappings.map(m => [`map:${m.id}`, `Mapping: ${m.label}`]), ['material', 'Material'], ['classification', 'Classification'], ...(forCondition ? [] : [['entity', 'IFC entity type']])];
    if (cur && !opts.some(o => o[0] === cur)) opts.push([cur, `${cur} (not in the models)`]);
    return `<select data-${name}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  }
  const leaves = c => (!c ? [] : c.all ? c.all : c.any ? c.any : [c]);
  function editor(v) {
    const el = body.querySelector('[data-rq="editor"]');
    const r = v ?? { title: '', severity: 'mandatory', scope: { models: [], disciplines: [] }, select: { entities: [], unknownCondition: 'insufficient' }, checks: [{ target: null, operator: 'not_empty', missing: 'fail' }], clarifications: [], status: 'new' };
    st.draft = structuredClone(r);
    st.mode = r.select.target === 'equipment' ? 'equipment' : 'ifc';
    const eqMode = st.mode === 'equipment';
    const classes = eqMode ? (st.eqCatalogue?.categories ?? []).map(c => c.id) : [...new Set(st.catalogue.models.flatMap(m => Object.keys(m.classes)))].sort();
    const classLabel = c => (eqMode ? st.eqCatalogue?.categories.find(x => x.id === c)?.label ?? c : c);
    const versions = st.rules.find(x => x.id === r.id)?.versions ?? [];
    const join = r.select.conditions?.any ? 'any' : 'all';
    el.innerHTML = panel({ title: r.id ? `${r.id} · version ${r.version}` : 'New rule', iconName: 'settings', bodyCls: 'pi-panel-scroll', actions: r.id ? p2(RULE, r.status) : '', body: `
      ${r.requirementId ? `<p class="pi-small">Requirement <b>${esc(r.requirementId)}</b>${(() => { const q = st.reqs?.find(x => x.id === r.requirementId); return q?.text ? `: <span class="pi-muted">${esc(q.text)}</span>` : ''; })()}</p>` : ''}
      ${r.origin ? `<p class="pi-small pi-muted">Origin: ${esc(r.origin)}${r.createdBy ? ` · created by ${esc(r.createdBy)}` : ''}${r.decidedBy ? ` · ${esc(r.status)} by ${esc(r.decidedBy)} ${esc(fmtTime(r.decidedAt))}` : ''}</p>` : ''}
      ${r.clarifications?.length ? `<div class="pi-alert pi-tone-warn"><b>Open questions (approval is blocked until resolved)</b><ul>${r.clarifications.map((c, i) => `<li>${esc(c)} ${st.canEdit ? `<button type="button" class="pi-link" data-resolve="${i}">mark resolved</button>` : ''}</li>`).join('')}</ul></div>` : ''}
      <form class="rq-form" data-form="rule">
        <label class="pi-field">Title<input data-f="title" value="${esc(r.title)}"></label>
        <label class="pi-field">Validation target<select data-f="target"><option value="ifc" ${eqMode ? '' : 'selected'}>IFC model elements</option><option value="equipment" ${eqMode ? 'selected' : ''} ${st.eqCatalogue ? '' : 'disabled'}>Equipment schedule records</option></select></label>
        <div class="setup-row"><label class="pi-field">Severity<select data-f="severity"><option ${r.severity === 'mandatory' ? 'selected' : ''}>mandatory</option><option ${r.severity === 'advisory' ? 'selected' : ''}>advisory</option></select></label>
          ${eqMode ? '<label class="pi-field">Sources<select data-f="models" multiple size="1" disabled><option>all equipment schedules</option></select><small class="pi-muted">records of linked schedules are validated together</small></label>' : `<label class="pi-field">Models<select data-f="models" multiple size="3">${st.catalogue.models.map(m => `<option value="${esc(m.code)}" ${r.scope.models.includes(m.code) ? 'selected' : ''}>${esc(m.code)} (${esc(m.discipline)})</option>`).join('')}</select><small class="pi-muted">none selected = all</small></label>`}
          <label class="pi-field">${eqMode ? 'Applies to equipment types' : 'Applies to IFC classes'}<select data-f="entities" multiple size="4">${[...new Set([...classes, ...r.select.entities])].map(c => `<option value="${esc(c)}" ${r.select.entities.includes(c) ? 'selected' : ''}>${esc(classLabel(c))}</option>`).join('')}</select></label></div>
        <fieldset class="rq-fs"><legend>Applicability conditions (${join === 'any' ? 'any' : 'all'} of)</legend>
          <select data-f="join"><option value="all" ${join === 'all' ? 'selected' : ''}>All must hold (AND)</option><option value="any" ${join === 'any' ? 'selected' : ''}>Any may hold (OR)</option></select>
          ${leaves(r.select.conditions).map((c, i) => `<div class="rq-line" data-cond="${i}">${targetSelect('ctarget', keyOf(c.target), { forCondition: true })}<select data-cop>${COND_OPS.map(o => `<option value="${o}" ${o === c.operator ? 'selected' : ''}>${esc(OPS[o] ?? o.replace('_', ' '))}</option>`).join('')}</select><input data-cval value="${esc(c.values ? c.values.join(', ') : c.value ?? '')}" placeholder="value"><button type="button" class="pi-link" data-del-cond="${i}">remove</button></div>`).join('')}
          <button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-add-cond>+ condition</button>
          <label class="pi-small">When a condition cannot be evaluated: <select data-f="unknown"><option value="insufficient" ${r.select.unknownCondition !== 'not_applicable' ? 'selected' : ''}>insufficient evidence</option><option value="not_applicable" ${r.select.unknownCondition === 'not_applicable' ? 'selected' : ''}>not applicable</option></select></label></fieldset>
        <fieldset class="rq-fs"><legend>Checks (all must pass)</legend>
          ${r.checks.map((c, i) => { const op = c.operator, hide = ok => (ok ? '' : 'hidden'); const valOps = ['equals', 'not_equals', 'in', 'not_in', 'gt', 'gte', 'lt', 'lte', 'entity_type', 'data_type', 'has_classification'];
            return `<div class="rq-line" data-check="${i}">${targetSelect('target', keyOf(c.target))}<select data-op>${Object.entries(OPS).map(([o, l]) => `<option value="${o}" ${o === op ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
            <input data-val value="${esc(c.values ? c.values.join(', ') : c.value ?? c.system ?? '')}" placeholder="${op === 'has_classification' ? 'classification system' : ['in', 'not_in', 'entity_type', 'data_type'].includes(op) ? 'values, comma separated' : 'value'}" ${hide(valOps.includes(op))}><input data-min value="${esc(c.min ?? '')}" placeholder="min" class="rq-num" ${hide(op === 'range')}><input data-max value="${esc(c.max ?? '')}" placeholder="max" class="rq-num" ${hide(op === 'range')}>
            <select data-unit title="unit" ${hide(['gt', 'gte', 'lt', 'lte', 'range', 'equals', 'not_equals'].includes(op))}>${UNITS.map(u => `<option value="${esc(u)}" ${u === (c.unit ?? '') ? 'selected' : ''}>${esc(u || 'no unit')}</option>`).join('')}</select><input data-pattern value="${esc(c.pattern ?? '')}" placeholder="${op === 'has_classification' ? 'code pattern (optional)' : 'pattern'}" ${hide(['pattern', 'has_classification'].includes(op))}>
            <select data-scope ${hide(op === 'unique')}><option value="model" ${c.uniqueScope !== 'project' ? 'selected' : ''}>unique per model</option><option value="project" ${c.uniqueScope === 'project' ? 'selected' : ''}>unique across models</option></select>
            <select data-missing><option value="fail" ${c.missing !== 'insufficient' ? 'selected' : ''}>missing = fail</option><option value="insufficient" ${c.missing === 'insufficient' ? 'selected' : ''}>missing = insufficient</option></select>
            ${r.checks.length > 1 ? `<button type="button" class="pi-link" data-del-check="${i}">remove</button>` : ''}</div>`; }).join('')}
          <button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-add-check>+ check</button></fieldset>
        <p class="pi-small">${esc(r.select.entities.join(', ') || '—')} where ${esc(condText(r.select.conditions))}: ${esc(r.checks.map(checkText).join(' AND '))}</p>
        ${st.canEdit ? `<div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-save>${r.id && ['approved', 'requires_revalidation'].includes(r.status) ? 'Save as new version' : 'Save'}</button>
          ${r.id ? `<button type="button" class="pi-btn pi-btn-sm" data-preview>${icon('eye', 15)} Preview (not official)</button>` : ''}
          ${r.status === 'draft' ? '<button type="button" class="pi-btn pi-btn-sm" data-rule-act="submit">Submit for review</button>' : ''}
          ${['draft', 'pending_review'].includes(r.status) ? '<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-rule-act="approve">Approve</button><button type="button" class="pi-btn pi-btn-sm" data-rule-act="reject">Reject</button>' : ''}</div>` : ''}
      </form><div data-rq="preview"></div>
      ${(() => { const trail = (st.audit ?? []).filter(a => r.id && String(a.item ?? '').startsWith(`${r.id} `)); return trail.length ? `<details class="kg-fold" ${['approved', 'pending_review'].includes(r.status) ? 'open' : ''}><summary>Review record (${trail.length})</summary><ul class="pi-list rq-trail">${trail.map(a => `<li><span><b>${esc(a.action.replace(/_/g, ' '))}</b> ${esc(a.item)} <span class="pi-small pi-muted">${esc(a.by ?? '')} · ${esc(fmtTime(a.at))}</span>${a.note ? `<br><span class="pi-small">${esc(a.note)}</span>` : ''}${a.detail?.resolutions ? `<ul class="pi-small">${a.detail.resolutions.map(x => `<li><span class="pi-muted">${esc(x.question)}</span><br>→ ${esc(x.resolution)}</li>`).join('')}</ul>` : ''}</span></li>`).join('')}</ul></details>` : ''; })()}
      ${versions.length > 1 ? `<details class="kg-fold"><summary>Versions (${versions.length})</summary><ul class="pi-list">${versions.map(x => `<li><span>v${x.version} ${p2(RULE, x.status)} <span class="pi-small pi-muted">${esc(x.createdBy ?? '')} ${esc(fmtTime(x.createdAt))}${x.decidedBy ? ` · ${esc(x.decidedBy)} ${esc(x.note ?? '')}` : ''}</span><br><span class="pi-small">${esc(x.checks.map(checkText).join(' AND '))}</span></span></li>`).join('')}</ul></details>` : ''}` });
  }
  function readEditor() {
    const el = body.querySelector('[data-rq="editor"]');
    const sel = n => [...el.querySelector(`[data-f="${n}"]`).selectedOptions].map(o => o.value);
    const num = v => (v === '' ? undefined : Number(v));
    const conds = [...el.querySelectorAll('[data-cond]')].map(row => {
      const t = row.querySelector('[data-ctarget]').value, op = row.querySelector('[data-cop]').value, raw = row.querySelector('[data-cval]').value.trim();
      if (!t) return null;
      const value = /^(true|false)$/i.test(raw) ? /^true$/i.test(raw) : raw !== '' && Number.isFinite(Number(raw)) && ['gt', 'gte', 'lt', 'lte'].includes(op) ? Number(raw) : raw;
      return { target: targetOf(t), operator: op, ...(['in', 'not_in'].includes(op) ? { values: raw.split(',').map(x => x.trim()).filter(Boolean) } : ['exists', 'not_exists', 'not_empty', 'has_material', 'has_classification'].includes(op) ? {} : op === 'pattern' ? { pattern: raw } : { value }) };
    }).filter(Boolean);
    const join = el.querySelector('[data-f="join"]').value;
    const checks = [...el.querySelectorAll('[data-check]')].map(row => {
      const op = row.querySelector('[data-op]').value, raw = row.querySelector('[data-val]').value.trim();
      const c = { target: targetOf(row.querySelector('[data-target]').value), operator: op, missing: row.querySelector('[data-missing]').value };
      if (['equals', 'not_equals'].includes(op)) c.value = /^(true|false)$/i.test(raw) ? /^true$/i.test(raw) : raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : raw;
      if (['in', 'not_in', 'entity_type', 'data_type'].includes(op)) c.values = raw.split(',').map(x => x.trim()).filter(Boolean);
      if (['gt', 'gte', 'lt', 'lte'].includes(op)) c.value = num(raw);
      if (op === 'range') { c.min = num(row.querySelector('[data-min]').value); c.max = num(row.querySelector('[data-max]').value); }
      const unit = row.querySelector('[data-unit]').value; if (unit) c.unit = unit;
      const pattern = row.querySelector('[data-pattern]').value.trim(); if (pattern) c.pattern = pattern;
      if (op === 'has_classification' && raw) c.system = raw;
      if (op === 'unique') c.uniqueScope = row.querySelector('[data-scope]').value;
      return c;
    });
    return { ...st.draft, title: el.querySelector('[data-f="title"]').value, severity: el.querySelector('[data-f="severity"]').value, scope: { models: sel('models'), disciplines: [] },
      select: { ...(st.mode === 'equipment' ? { target: 'equipment' } : {}), entities: sel('entities'), ...(conds.length ? { conditions: conds.length === 1 ? conds[0] : { [join]: conds } } : {}), unknownCondition: el.querySelector('[data-f="unknown"]').value }, checks, clarifications: st.draft.clarifications ?? [] };
  }
  async function newMapping() {
    const el = drawer.open({ title: 'New property mapping', subtitle: 'which model property holds a field the requirements name', width: 640, body: `<form class="setup-form" onsubmit="return false">
      <label class="pi-field">Field (as the requirement says it)<input data-m="label" placeholder="e.g. asset identifier, room number"></label>
      <label class="pi-field">Mapping id<input data-m="id" placeholder="e.g. asset_identifier"></label>
      <label class="pi-field">Applies to IFC classes (comma separated)<input data-m="entities" placeholder="e.g. IfcElectricDistributionBoard"></label>
      <button type="button" class="pi-btn pi-btn-sm" data-m-suggest>Suggest candidates</button><div data-m="cands"></div></form>` });
    el.addEventListener('click', async e => {
      const t = e.target.closest('button');
      if (!t) return;
      const v = k => el.querySelector(`[data-m="${k}"]`).value.trim();
      if (t.dataset.mSuggest !== undefined) {
        const s = await piRequest('/intel/requirements/mappings/suggest', { method: 'POST', body: { label: v('label'), entities: v('entities').split(',').map(x => x.trim()).filter(Boolean) } });
        el.querySelector('[data-m="cands"]').innerHTML = `${s.ambiguous ? '<p class="pi-alert pi-tone-warn">Several properties fit about equally well: choose the one the project means.</p>' : ''}${s.note && !s.ambiguous ? `<p class="pi-small pi-muted">${esc(s.note)}</p>` : ''}
          <table class="pi-table"><thead><tr><th>Model</th><th>Property</th><th>Coverage</th><th>Samples</th><th></th></tr></thead><tbody>${s.candidates.map((c, i) => `<tr><td>${esc(c.model)}</td><td>${esc(c.label)}</td><td>${Math.round(c.coverage * 100)}% (${c.withValue}/${c.applicableElements} with a value)</td><td class="pi-small">${esc(c.samples.join(', '))}</td><td><button type="button" class="pi-btn pi-btn-sm" data-pick="${i}">Use</button></td></tr>`).join('')}</tbody></table>
          <p class="pi-small pi-muted">Similar names are not assumed to mean the same thing; GlobalId is never offered as a client identifier.</p>`;
        st.cands = s.candidates;
      }
      if (t.dataset.pick !== undefined) {
        const c = st.cands[Number(t.dataset.pick)];
        if (await run(() => piRequest(`/intel/requirements/mappings/${encodeURIComponent(v('id') || v('label').toLowerCase().replace(/[^a-z0-9]+/g, '_'))}`, { method: 'PUT', body: { label: v('label'), sources: [{ target: c.target }], note: `Chosen from ${Math.round(c.coverage * 100)}% coverage on ${c.model}` } }), t)) { drawer.close(); void render(); }
      }
    });
  }

  // ---------------------------------------------------------------- results
  async function results() {
    const d = await piRequest('/intel/requirements/results');
    st.results = d.results;
    const with_ = d.results.filter(r => r.run);
    const count = k => with_.filter(r => r.run.status === k).length;
    body.innerHTML = `<div class="kg-stats">${[['Models checked', new Set(with_.flatMap(r => r.run.perModel.filter(p => p.applicable).map(p => p.code))).size], ['Approved rules', d.results.length], ['Rules passing', count('pass')], ['Rules failing', count('fail')], ['Rules with insufficient evidence', count('insufficient') + count('error')], ['Failed elements', with_.reduce((n, r) => n + r.run.totals.failed, 0)], ['Not validated by a rule', d.manualReview.length + (d.conflicts?.length ?? 0)]]
      .map(([l, v]) => `<div class="rc-stat"><div><b>${v}</b><span>${esc(l)}</span></div></div>`).join('')}</div>
      ${d.metadata?.some(m => m.state !== 'ready') ? `<p class="pi-alert pi-tone-info">${icon('info', 15)} Model metadata is not extracted for ${esc(d.metadata.filter(m => m.state !== 'ready').map(m => `${m.code} (${m.state.replace('_', ' ')})`).join(', '))}: rules that need types, materials, classifications or units report insufficient evidence there.</p>` : ''}
      <div class="rq-res"><section class="pi-panel rq-res-list"><header class="pi-panel-head"><h2>Approved rules · latest official results</h2></header><div class="pi-panel-body flush pi-panel-scroll">
        ${d.results.length ? `<table class="pi-table"><thead><tr><th>Rule</th><th>Result</th><th class="num">Applicable</th><th class="num">Pass</th><th class="num">Fail</th><th class="num">Insuff.</th><th class="num">N/A</th></tr></thead><tbody>
          ${d.results.map(x => `<tr class="rq-row ${x.rule.id === st.rule ? 'active' : ''}" data-result="${esc(x.rule.id)}"><td><div class="pi-cell-2"><span><b>${esc(x.rule.id)}</b> v${x.rule.version} ${esc(x.rule.title)}</span><small class="pi-muted">${x.stale.length ? `<span class="pi-text-warn">stale: ${esc(x.stale.join('; '))}</span>` : x.run ? `run ${esc(fmtTime(x.run.at))}` : 'not run yet'}</small></div></td>
            <td>${x.run ? p2(RES, x.run.status) : pill('unk', 'Not run')}</td>${['applicable', 'passed', 'failed', 'insufficient', 'notApplicable'].map(k => `<td class="num">${x.run?.totals[k] ?? '—'}</td>`).join('')}</tr>`).join('')}</tbody></table>`
          : emptyState({ icon: 'check', title: 'No approved rules', text: 'Approve rules in the Rule Library; only approved rules give official results.' })}
        ${d.manualReview.length || d.conflicts?.length ? `<details class="kg-fold" open><summary>Not validated by a rule (${d.manualReview.length + (d.conflicts?.length ?? 0)})</summary><ul class="pi-list rq-trail">
          ${(d.conflicts ?? []).map(c => `<li><span>${pill('warn', 'Conflict')} ${esc(c.note)}<br><span class="pi-small pi-muted">${c.requirements.map(x => esc(x.restricted || !x.text ? x.id : `${x.value}: “${x.text}” (${x.fileName}, ${x.location})`)).join('<br>')}</span><br><span class="pi-small">Next action: the project decides which requirement applies; rules for either side cannot be approved until then.</span></span></li>`).join('')}
          ${d.manualReview.map(r => `<li><span>${p2(CAP, r.capability)} ${esc(r.title)}<br><span class="pi-small pi-muted">${esc(r.capabilityBasis ?? '')}</span><br><span class="pi-small">Next action: ${esc({ manual_review: 'inspection or a manual check by the responsible party', specialised_capability: 'a specialist check (e.g. an engineering calculation) outside the rule engine', requires_additional_model_data: 'the model author adds the missing information, then the rule can be completed' }[r.capability] ?? 'manual review')}</span></span></li>`).join('')}</ul></details>` : ''}</div></section>
        <section class="pi-panel rq-res-detail" data-rq="detail"><div class="pi-panel-body">${emptyState({ icon: 'search', title: 'Choose a rule', text: 'Its failed elements are listed and highlighted in the model.' })}</div></section>
        <section class="pi-panel rq-viewer"><div class="pi-panel-body inv-viewer"></div></section></div>`;
    if (app.project?.acc?.linked) st.panel = mountViewerPanel(body.querySelector('.rq-viewer .inv-viewer'), { levels: true, levelsOpen: false, legend: false, footnote: false, compactTools: true, onSelect: sel => elementCard(sel) });
    else body.querySelector('.rq-viewer .inv-viewer').innerHTML = emptyState({ icon: 'cube', title: 'No BIM models for this project' });
    if (st.rule && d.results.some(x => x.rule.id === st.rule)) void detail(st.rule);
  }
  async function detail(ruleId) {
    const x = st.results.find(r => r.rule.id === ruleId);
    // Another rule: the previous rule's isolation and highlight no longer apply (its elements may be in another model).
    if (st.panel && (st.isolated || st.bad)) { if (st.isolated) st.panel.isolate('all'); st.panel.setHighlight(null); st.isolated = false; }
    const el = body.querySelector('[data-rq="detail"] .pi-panel-body');
    if (!x?.run) { el.innerHTML = emptyState({ icon: 'info', title: 'Not run yet', text: 'Run approved rules.' }); return; }
    const res = await piRequest(`/intel/requirements/runs/${encodeURIComponent(x.run.runId)}/results`);
    const bad = res.results.filter(r => ['fail', 'insufficient', 'error'].includes(r.result));
    const q = x.run.requirement;
    const models = x.run.perModel.filter(p => p.applicable);
    el.innerHTML = `<h3 class="rq-h">${esc(x.rule.id)} v${x.rule.version} · ${esc(x.rule.title)} ${p2(RES, x.run.status)}</h3>
      ${q ? (q.restricted && !q.text ? '<p class="pi-small pi-muted">Source requirement: restricted document.</p>' : `<div class="kg-ev"><div class="pi-small"><b>${esc(q.fileName)}</b> · ${esc(q.location)}</div><blockquote>${esc(q.text)}</blockquote></div>`) : ''}
      <dl class="pi-dl"><dt>Expected</dt><dd class="pi-small">${esc(bad[0]?.expected ?? res.results.find(r => r.expected)?.expected ?? '—')}</dd>
        <dt>Models</dt><dd class="pi-small">${models.map(p => `${esc(p.code)} V${esc(p.versionNumber)}: ${p.failed} fail · ${p.passed} pass · ${p.insufficient} insufficient${p.metadata ? '' : ' · no metadata'}`).join('<br>') || 'no applicable elements'}</dd>
        <dt>Responsible</dt><dd class="pi-small">${esc(q?.responsibleRole ?? `Not established by the documents; the ${models.map(p => p.discipline).filter(Boolean).join(' / ')} model author is the natural owner`)}</dd>
        <dt>Next action</dt><dd class="pi-small">${bad.length ? `Ask the model author to correct ${bad.filter(b => b.result === 'fail').length} element(s)${bad.some(b => b.result === 'insufficient') ? `, and provide the evidence missing for ${bad.filter(b => b.result === 'insufficient').length}` : ''}; re-run after the next model version. Models are never changed here.` : 'None: every applicable element passes.'}</dd></dl>
      <p class="pi-small">${x.run.authoritative ? 'Official result (approved rule).' : 'Preview.'} Run ${esc(x.run.runId)} · ${esc(fmtTime(x.run.at))}</p>
      ${bad.length ? `<div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-highlight="${esc(ruleId)}">${icon('eye', 15)} Highlight in the model (${bad.length})</button><button type="button" class="pi-btn pi-btn-sm" data-isolate-bad>${icon('filter', 15)} Isolate affected model</button></div>
        <div data-rq="elcard"></div>
        <table class="pi-table"><thead><tr><th>Element</th><th>Model</th><th>Result</th><th>Actual</th><th>Why</th><th></th></tr></thead><tbody>${bad.slice(0, 200).map(b => `<tr><td><div class="pi-cell-2"><span>${esc(b.name ?? b.globalId)}</span><small class="pi-mono pi-muted">${esc(b.ifcClass)} · ${esc(b.globalId)}</small></div></td><td>${esc(b.code)}</td><td>${p2(RES, b.result)}</td><td class="pi-small">${esc(shownValue(b))}</td><td class="pi-small">${esc(b.reason ?? '')}</td>
          <td><button type="button" class="pi-btn pi-btn-sm" data-fly="${esc(`${b.code}|${b.globalId}`)}" title="Select the element and fly to it">${icon('zoom', 14)} Show</button></td></tr>`).join('')}</tbody></table>` : '<p class="pi-text-ok">Every applicable element passes.</p>'}`;
    st.bad = bad; st.elResults = res.results; st.detailRun = x;
  }
  /** The validation result of the element selected in the viewer (or from the list): actual vs expected, source, model version. */
  function elementCard(sel) {
    const el = body.querySelector('[data-rq="elcard"]');
    if (!el) return;
    if (!sel) { el.innerHTML = ''; return; }
    const r = (st.elResults ?? []).find(x => x.code === sel.code && x.globalId === sel.globalId);
    const pm = st.detailRun?.run.perModel.find(p => p.code === sel.code);
    el.innerHTML = r ? `<div class="pi-alert ${r.result === 'pass' ? 'pi-tone-ok' : r.result === 'not_applicable' ? 'pi-tone-info' : 'pi-tone-warn'} rq-elcard"><b>${esc(r.name ?? r.globalId)}</b> ${p2(RES, r.result)} <span class="pi-small pi-mono pi-muted">${esc(r.ifcClass)} · ${esc(r.globalId)}</span>
      <dl class="pi-dl"><dt>Current value</dt><dd>${esc(shownValue(r))}</dd><dt>Expected</dt><dd>${esc(r.expected ?? '—')}</dd><dt>Why</dt><dd>${esc(r.reason ?? (r.result === 'pass' ? 'meets the rule' : '—'))}</dd>
        <dt>Read from</dt><dd>${esc(r.source ?? '—')}</dd><dt>Model</dt><dd>${esc(sel.code)} V${esc(pm?.versionNumber ?? '?')} · rule ${esc(st.detailRun?.rule.id)} v${esc(st.detailRun?.rule.version)}</dd></dl></div>`
      : `<p class="pi-small pi-muted">${esc(sel.element?.name ?? sel.globalId)} is not selected by this rule.</p>`;
  }
  async function flyTo(code, globalId) {
    const v = await st.panel?.ready;
    if (!v) return;
    await v.select(code, globalId);
    v.zoomToSelected();
  }
  async function isolateBad() {
    await st.panel?.ready;
    const codes = [...new Set((st.bad ?? []).map(b => b.code))];
    st.panel.isolate(codes.length === 1 ? codes[0] : 'all');
    st.isolated = codes.length === 1;
    await highlight();
  }
  /** Highlights exactly the failed / insufficient elements; elements without 3D geometry (e.g. spaces without a body) are named, not hidden. */
  async function highlight() {
    const byCode = {};
    for (const b of st.bad ?? []) (byCode[b.code] ??= []).push(b.globalId);
    const v = await st.panel?.ready;
    if (!st.panel) return;
    const n = (st.bad ?? []).length;
    st.panel.setHighlight(byCode, { label: `<b>${n}</b> element${n === 1 ? '' : 's'} fail${n === 1 ? 's' : ''} or lack${n === 1 ? 's' : ''} evidence` });
    const shown = v?.highlightCount?.() ?? n;
    if (shown < n) st.panel.setHighlight(byCode, { label: `<b>${n}</b> element${n === 1 ? '' : 's'} fail${n === 1 ? 's' : ''} or lack${n === 1 ? 's' : ''} evidence · <b>${shown}</b> highlighted; ${n - shown} ha${n - shown === 1 ? 's' : 've'} no 3D geometry in the model (listed only)` });
  }

  // ---------------------------------------------------------------- history
  async function historyTab() {
    const d = await piRequest('/intel/requirements/runs');
    body.innerHTML = panel({ title: `Validation runs (${d.runs.length})`, iconName: 'history', bodyCls: 'flush pi-panel-scroll', body: d.runs.length ? `<table class="pi-table"><thead><tr><th>When</th><th>Rule</th><th>Kind</th><th>Models</th><th>Result</th><th class="num">Fail</th><th class="num">Pass</th><th class="num">Time</th><th>Change from previous</th></tr></thead><tbody>
      ${d.runs.map(r => `<tr><td class="pi-small">${esc(fmtTime(r.at))}</td><td><b>${esc(r.ruleId)}</b> v${r.ruleVersion}<br><span class="pi-small pi-muted">${esc(r.ruleTitle ?? '')}</span></td><td>${r.authoritative ? pill('ok', 'Official') : pill('unk', 'Preview')}</td>
        <td class="pi-small">${r.perModel.map(p => `${esc(p.code)} V${esc(p.versionNumber)}`).join(', ')}</td><td>${p2(RES, r.status)}</td><td class="num">${r.totals.failed}</td><td class="num">${r.totals.passed}</td><td class="num">${r.durationMs} ms</td>
        <td class="pi-small">${r.change ? `${r.change.failed > 0 ? `+${r.change.failed}` : r.change.failed} fail, ${r.change.passed > 0 ? `+${r.change.passed}` : r.change.passed} pass${r.change.models !== r.change.previousModels ? ` · models ${esc(r.change.previousModels)} → ${esc(r.change.models)}` : ''}` : '—'}</td></tr>`).join('')}</tbody></table>` : emptyState({ icon: 'history', title: 'No runs yet' }) });
  }

  async function render() {
    for (const b of host.querySelectorAll('[data-subtab]')) b.setAttribute('aria-selected', String(b.dataset.subtab === st.tab));
    setUrl();
    void actions();
    body.innerHTML = loadingState();
    try {
      if (!st.reqs && st.tab !== 'requirements') st.reqs = (await piRequest('/intel/requirements/list')).requirements;
      await ({ requirements, rules, results, history: historyTab })[st.tab]();
    } catch (error) { if (!st.disposed) body.innerHTML = errorState(error); }
  }

  async function onClick(event) {
    const t = event.target.closest('button, tr[data-req], tr[data-result]');
    if (!t) return;
    if (t.dataset.subtab) { st.tab = t.dataset.subtab; return render(); }
    if (t.dataset.req) return openRequirement(t.dataset.req);
    if (t.dataset.result) { st.rule = t.dataset.result; setUrl(); for (const r of body.querySelectorAll('tr[data-result]')) r.classList.toggle('active', r.dataset.result === st.rule); return detail(st.rule); }
    if (t.dataset.highlight) return highlight();
    if (t.dataset.fly) { const [code, gid] = t.dataset.fly.split('|'); return flyTo(code, gid); }
    if (t.dataset.isolateBad !== undefined) return isolateBad();
    if (t.dataset.act === 'extract') { if (await run(() => piRequest('/intel/requirements/extract', { method: 'POST', body: {} }), t)) return render(); return; }
    if (t.dataset.act === 'metadata') { if (await run(() => piRequest('/intel/requirements/metadata', { method: 'POST', body: {} }), t)) void actions(); return; }
    if (t.dataset.act === 'run') { if (await run(() => piRequest('/intel/requirements/runs', { method: 'POST', body: {} }), t)) { st.tab = 'results'; return render(); } return; }
    if (t.dataset.draft) { if (await run(async () => { const d = await piRequest('/intel/requirements/rules/draft', { method: 'POST', body: { requirementId: t.dataset.draft } }); if (!d.drafted) throw new Error(`No rule drafted (${(CAP[d.capability]?.[1] ?? d.capability)}): ${d.reasons.join('; ')}`); st.rule = d.rule.id; }, t)) { drawer.close(); st.tab = 'rules'; return render(); } return; }
    if (t.dataset.manual) { const r = st.reqs.find(x => x.id === t.dataset.manual); drawer.close(); st.tab = 'rules'; st.rule = null; await render(); return editor({ title: r.title, requirementId: r.id, severity: 'mandatory', scope: { models: [], disciplines: [] }, select: { entities: r.entities ?? [], unknownCondition: 'insufficient' }, checks: [{ target: r.propertyRef ? { kind: 'property', level: 'any', pset: r.propertyRef.pset, name: r.propertyRef.name } : null, operator: 'not_empty', missing: 'fail' }], clarifications: [], status: 'new' }); }
    if (t.dataset.rule) { st.rule = t.dataset.rule; st.resolutions = []; setUrl(); for (const b of body.querySelectorAll('[data-rule]')) b.classList.toggle('active', b.dataset.rule === st.rule); return editor(st.rules.find(r => r.id === st.rule)?.versions[0]); }
    if (t.dataset.newRule !== undefined) { st.rule = null; return editor(null); }
    if (t.dataset.newMapping !== undefined) return newMapping();
    if (t.dataset.addCond !== undefined) { const d = readEditor(); const ls = [...leaves(d.select.conditions), { target: null, operator: 'equals', value: '' }]; st.draft = { ...d, select: { ...d.select, conditions: { all: ls } } }; return editor({ ...st.draft }); }
    if (t.dataset.delCond !== undefined) { const d = readEditor(); const ls = leaves(d.select.conditions).filter((_, i) => i !== Number(t.dataset.delCond)); const { conditions, ...sel } = d.select; return editor({ ...d, select: ls.length ? { ...sel, conditions: ls.length === 1 ? ls[0] : { all: ls } } : sel }); }
    if (t.dataset.addCheck !== undefined) { const d = readEditor(); return editor({ ...d, checks: [...d.checks, { target: null, operator: 'not_empty', missing: 'fail' }] }); }
    if (t.dataset.delCheck !== undefined) { const d = readEditor(); return editor({ ...d, checks: d.checks.filter((_, i) => i !== Number(t.dataset.delCheck)) }); }
    if (t.dataset.resolve !== undefined) {
      const d = readEditor(), i = Number(t.dataset.resolve);
      const answer = prompt(`How is this resolved (the evidence)?\n\n${d.clarifications[i]}`, '');
      if (!answer?.trim()) return;
      st.resolutions = [...(st.resolutions ?? []), { question: d.clarifications[i], resolution: answer.trim() }];
      d.clarifications = d.clarifications.filter((_, k) => k !== i); return editor(d);
    }
    if (t.dataset.save !== undefined) {
      const d = readEditor();
      const payload = { rule: { title: d.title, severity: d.severity, scope: d.scope, select: d.select, checks: d.checks, clarifications: d.clarifications, requirementId: d.requirementId }, requirementId: d.requirementId, resolutions: st.resolutions ?? [] };
      if (await run(async () => { const r = d.id ? await piRequest(`/intel/requirements/rules/${d.id}`, { method: 'PUT', body: payload }) : await piRequest('/intel/requirements/rules', { method: 'POST', body: payload }); st.rule = r.rule.id; st.resolutions = []; }, t)) return render();
      return;
    }
    if (t.dataset.preview !== undefined) {
      const d = st.draft;
      await run(async () => {
        const p = await piRequest(`/intel/requirements/rules/${d.id}/preview`, { method: 'POST', body: {} });
        body.querySelector('[data-rq="preview"]').innerHTML = `<div class="pi-alert pi-tone-info"><b>Preview, not an official result.</b> ${p2(RES, p.run.status)} · applicable ${p.run.totals.applicable}, pass ${p.run.totals.passed}, fail ${p.run.totals.failed}, insufficient ${p.run.totals.insufficient}, not applicable ${p.run.totals.notApplicable}${p.run.totals.errors ? `, errors ${p.run.totals.errors}` : ''} (${p.run.durationMs} ms)</div>
          <table class="pi-table"><tbody>${p.sample.slice(0, 15).map(s => `<tr><td>${esc(s.name ?? s.globalId)}</td><td>${esc(s.code)}</td><td>${p2(RES, s.result)}</td><td class="pi-small">${esc(shownValue(s))}</td><td class="pi-small">${esc(s.reason ?? '')}</td></tr>`).join('')}</tbody></table>`;
      }, t);
      return;
    }
    if (t.dataset.ruleAct) {
      const note = t.dataset.ruleAct === 'approve' ? prompt('Approval note (what you checked):', '') : t.dataset.ruleAct === 'reject' ? prompt('Why is it rejected?', '') : '';
      if (note === null) return;
      if (await run(() => piRequest(`/intel/requirements/rules/${st.draft.id}/${t.dataset.ruleAct}`, { method: 'POST', body: { note } }), t)) return render();
    }
  }
  async function onChange(event) {
    const t = event.target;
    if (t.dataset.filter) { st.filters[t.dataset.filter] = t.value || undefined; return requirements(); }
    if (t.matches('[data-op]')) return editor(readEditor());
    if (t.matches('[data-f="target"]')) { const d = readEditor(); const { conditions, ...sel } = d.select; return editor({ ...d, scope: { models: [], disciplines: [] }, select: { ...sel, target: t.value === 'equipment' ? 'equipment' : undefined, entities: [] }, checks: [{ target: null, operator: 'not_empty', missing: 'fail' }] }); }
    if (t.dataset.capability && t.value) {
      const note = prompt('Basis for the change (kept in the audit trail):', '');
      if (!note?.trim()) { t.value = ''; return; }
      if (await run(() => piRequest(`/intel/requirements/requirements/${t.dataset.capability}`, { method: 'PUT', body: { capability: t.value, note } }))) { drawer.close(); return render(); }
      return;
    }
    if (t.dataset.review && t.value) { if (await run(() => piRequest(`/intel/requirements/requirements/${t.dataset.review}`, { method: 'PUT', body: { reviewStatus: t.value } }))) { drawer.close(); return render(); } }
  }
  host.addEventListener('click', onClick);
  host.addEventListener('change', onChange);
  void render();
  return { destroy() { st.disposed = true; clearTimeout(st.poll); drawer.close(); st.panel?.destroy?.(); } };
}
