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
import { createInvestigationModal } from '../ui/investigationModal.js';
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

/** Validation method groups (the brief's distinctions), from the existing capability classification. */
const METHOD = { automatic: ['auto', 'Automatically checkable', 'ok'], after_property_mapping: ['config', 'Configurable · mapping first', 'info'], requires_additional_model_data: ['config', 'Configurable · needs model data', 'info'],
  after_applicability_clarification: ['clarify', 'Awaiting clarification', 'warn'], manual_review: ['manual', 'Manual engineering review', 'unk'], specialised_capability: ['manual', 'Manual · specialised check', 'unk'],
  unsupported: ['unsupported', 'Unsupported', 'bad'], not_applicable_to_models: ['na', 'Not applicable to the models', 'unk'], not_a_requirement: ['na', 'Not a requirement', 'unk'] };
const methodPill = c => pill(METHOD[c]?.[2] ?? 'unk', METHOD[c]?.[1] ?? String(c ?? '—').replace(/_/g, ' '));
/** Approval of an extracted requirement: never approved by extraction alone (AI or rule-based). */
const APPROVAL = { confirmed: ['ok', 'Confirmed'], ai: ['warn', 'AI-extracted · not approved'], unreviewed: ['warn', 'Extracted · not reviewed'], not_applicable: ['unk', 'Not applicable'], rejected: ['unk', 'Rejected'] };
function approvalOf(r) {
  const k = r.reviewStatus && r.reviewStatus !== 'unreviewed' ? r.reviewStatus : r.method === 'ai' || /\bAI\b/.test(r.capabilityBasis ?? '') ? 'ai' : 'unreviewed';
  const note = k === 'ai' ? 'Extracted or classified with AI assistance: a proposal, not an approved requirement, until a project administrator confirms it.' : k === 'unreviewed' ? 'Extracted from the document; not reviewed yet, so it is not an approved requirement.' : `Review decision: ${k.replace(/_/g, ' ')}.`;
  return { key: k, pill: APPROVAL[k] ?? ['unk', k], note };
}
const ruleAvailability = r => ((r.rules ?? []).length ? r.rules.map(x => `${esc(x.id)} ${p2(RULE, x.status)}`).join('<br>') : '<span class="pi-muted">No rule</span>');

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
  /** The shared investigation modal (one at a time; requirement, rule, result or run). */
  function showModal({ head, tabs = '', body: html, foot = '' }) {
    if (!st.modal) {
      st.modal = createInvestigationModal({ label: 'Investigation', onClose: () => { dropPanel(); st.rule = null; setUrl(); }, onClick: e => { const t = e.target.closest('[data-mclose]'); if (t) { st.modal.close(); return; } void onClick(e); } });
      st.modal.root.addEventListener('change', e => { void onChange(e); });
    }
    dropPanel();
    st.modal.render({ head, tabs, foot });
    st.modal.body(html);
    if (!st.modal.isOpen) st.modal.open();
  }
  const edRoot = () => (st.modal?.isOpen ? st.modal.root : body);
  const closeDetail = () => { drawer.close(); st.modal?.close(); };
  function dropPanel() { const p0 = st.panel; st.panel = null; if (p0) { void p0.ready?.then(v => v?.setLayers?.(null)).catch(() => {}); p0.destroy?.(); } }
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
    const [d, rl] = await Promise.all([piRequest('/intel/requirements/list'), piRequest('/intel/requirements/rules').catch(() => ({ rules: [] }))]);
    st.reqs = d.requirements; st.rules = rl.rules;
    st.ruleScope = new Map(rl.rules.map(r => [r.id, r.versions[0]?.scope?.models ?? []]));
    const f = st.filters;
    const opt = (k, vals, label, lab = v => v) => `<label class="pi-field rq-filter">${label}<select data-filter="${k}"><option value="">All</option>${[...new Set(vals.filter(Boolean))].sort().map(v => `<option value="${esc(v)}" ${f[k] === v ? 'selected' : ''}>${esc(lab(v))}</option>`).join('')}</select></label>`;
    const modelsOf = r => [...new Set((r.rules ?? []).flatMap(x => st.ruleScope?.get(x.id) ?? []))];
    const rows = d.requirements.filter(r => (!f.discipline || (r.disciplines ?? []).includes(f.discipline)) && (!f.model || modelsOf(r).includes(f.model)) && (!f.capability || r.capability === f.capability)
      && (!f.approval || approvalOf(r).key === f.approval) && (!f.group || (r.statementType === 'mandatory' && METHOD[r.capability]?.[0] === f.group)) && (!f.type || r.statementType === f.type) && (!f.q || `${r.id} ${r.clause ?? ''} ${r.title ?? ''} ${r.fileName ?? ''}`.toLowerCase().includes(f.q.toLowerCase())));
    const mand = d.requirements.filter(r => r.statementType === 'mandatory');
    const group = k => mand.filter(r => METHOD[r.capability]?.[0] === k).length;
    body.innerHTML = `<p class="rq-scope pi-small pi-muted">${mand.length} mandatory requirement${mand.length === 1 ? '' : 's'} of ${d.requirements.length} extracted · the cards count the mandatory ones by validation method</p>
      <div class="rq-kpis">${[['Automatically checkable', group('auto'), 'ok', 'automatic'], ['Configurable', group('config'), '', 'after_property_mapping'], ['Awaiting clarification', group('clarify'), 'warn', 'after_applicability_clarification'], ['Manual engineering review', group('manual'), '', 'manual_review'], ['Unsupported', group('unsupported'), 'bad', 'unsupported']]
      .map(([l, v, t, c]) => `<button type="button" class="ws-kpi ${v ? t : ''} ${f.group === METHOD[c][0] ? 'active' : ''}" data-kpicap="${METHOD[c][0]}"><span>${esc(l)}</span><b>${v}</b></button>`).join('')}</div>
      ${d.conflicts.length ? `<div class="pi-alert pi-tone-warn">${icon('warning', 15)} ${d.conflicts.length} conflicting requirement${d.conflicts.length === 1 ? '' : 's'} awaiting clarification: ${d.conflicts.map(c => esc(c.note)).join(' · ')}</div>` : ''}
      ${d.changed.length ? `<div class="pi-alert pi-tone-info">${icon('history', 15)} ${d.changed.length} requirement(s) changed in a newer document version; their approved rules are flagged for revalidation.</div>` : ''}
      <section class="pi-panel rq-reg"><header class="pi-panel-head rq-reg-head"><h2>Requirements <span class="pi-muted pi-small">${rows.length} of ${d.requirements.length}</span></h2>
        <div class="rq-filters">${`<label class="pi-field rq-filter rq-q">Search<input data-filter="q" value="${esc(f.q ?? '')}" placeholder="ID, clause, text, document"></label>`}${opt('discipline', d.requirements.flatMap(r => r.disciplines ?? []), 'Discipline')}${opt('model', d.requirements.flatMap(modelsOf), 'Model')}
          ${opt('type', d.requirements.map(r => r.statementType), 'Category', v => TYPE[v]?.[1] ?? v)}${opt('capability', d.requirements.map(r => r.capability), 'Validation method', v => CAP[v]?.[1] ?? v)}${opt('approval', d.requirements.map(r => approvalOf(r).key), 'Approval', v => APPROVAL[v]?.[1] ?? v)}</div></header>
      <div class="pi-panel-body flush">${rows.length ? `<table class="pi-table rq-table"><thead><tr><th>ID</th><th>Requirement</th><th>Source document</th><th>Discipline / model</th><th>Category</th><th>Validation method</th><th>Rule</th><th>Approval</th><th></th></tr></thead><tbody>
        ${rows.map(r => `<tr class="rq-row" data-req="${esc(r.id)}" tabindex="0"><td class="pi-small pi-mono">${esc(r.clause ?? r.id)}</td><td><span class="rq-title">${esc(r.restricted && !r.text ? 'Restricted requirement' : r.title)}</span></td>
          <td class="pi-small">${esc(r.fileName ?? '—')}<br><span class="pi-muted">${esc(r.location ?? '')}</span></td><td class="pi-small">${esc((r.disciplines ?? []).join(', ') || '—')}${modelsOf(r).length ? `<br><span class="pi-muted">${esc(modelsOf(r).join(', '))}</span>` : ''}</td>
          <td>${p2(TYPE, r.statementType)}</td><td>${methodPill(r.capability)}</td><td class="pi-small">${ruleAvailability(r)}</td><td>${pill(...approvalOf(r).pill)}</td><td><button type="button" class="pi-btn pi-btn-sm" data-req="${esc(r.id)}">View</button></td></tr>`).join('')}</tbody></table>`
        : d.requirements.length ? emptyState({ icon: 'filter', title: 'No requirement matches these filters' }) : emptyState({ icon: 'clipboard', title: 'No requirements yet', text: 'Read the project\'s specifications (documents classified as specification in Project setup). Extracted requirements are proposals until reviewed.' })}</div></section>`;
  }
  /** A requirement in the shared investigation modal: original text and source, applicable models, linked rules; review controls with rights. */
  function openRequirement(id) {
    const r = st.reqs.find(x => x.id === id);
    if (!r) return;
    const restricted = r.restricted && !r.text;
    const linked = (r.rules ?? []).map(x => `<tr><td><b>${esc(x.id)}</b> v${esc(x.version)}</td><td>${p2(RULE, x.status)}</td><td class="pi-small">${esc(st.rules?.find(y => y.id === x.id)?.versions[0]?.title ?? '')}</td></tr>`).join('');
    const ap = approvalOf(r);
    showModal({ head: `<span class="ws-ic">${icon('clipboard', 20)}</span><div class="im-title"><b>${esc(restricted ? 'Restricted requirement' : r.title)}</b><span class="pi-small pi-muted">${esc(r.clause ? `${r.clause} · ` : '')}${esc(r.id)} · Requirement</span></div>${pill(...ap.pill)}<button type="button" class="pi-icon-btn" data-mclose aria-label="Close">${icon('close')}</button>`,
      body: restricted ? '<p class="pi-alert pi-tone-warn">This requirement comes from a restricted document: its text is not shown without rights.</p>' : `
      ${ap.key !== 'confirmed' ? `<p class="pi-alert pi-tone-info pi-small">${icon('info', 14)} ${esc(ap.note)}</p>` : ''}
      <p class="pi-section-title">Original requirement text</p>
      <div class="kg-ev"><div class="pi-small"><b>${esc(r.fileName)}</b> · ${esc(r.location)} <span class="pi-muted">· document version ${esc(String(r.docVersion ?? '').replace(/^.*version=/, 'V') || 'not recorded')} · read by ${esc(r.method)}</span></div><blockquote>${esc(r.excerpt ?? r.text)}</blockquote></div>
      ${r.previousText ? `<p class="pi-small"><b>Changed from:</b> <span class="pi-muted">${esc(r.previousText)}</span></p>` : ''}
      <div class="im-hist-grid"><section><p class="pi-section-title">What it requires</p><dl class="pi-dl pi-dl-tight"><dt>Category</dt><dd>${esc(TYPE[r.statementType]?.[1] ?? r.statementType)}</dd><dt>Applies to</dt><dd>${esc((r.entities ?? []).join(', ') || 'not stated')}</dd><dt>Information</dt><dd>${esc(r.information ?? '—')}</dd><dt>Criteria</dt><dd>${esc(r.criteria ?? '—')}${r.unit ? ` ${esc(r.unit)}` : ''}</dd><dt>Discipline</dt><dd>${esc((r.disciplines ?? []).join(', ') || '—')}</dd><dt>Responsible</dt><dd>${esc(r.responsibleRole ?? 'Not established')}</dd></dl></section>
        <section><p class="pi-section-title">How it is validated</p><dl class="pi-dl pi-dl-tight"><dt>Validation method</dt><dd>${methodPill(r.capability)}<br><span class="pi-small pi-muted">${esc(r.capabilityBasis ?? '')}</span></dd><dt>Applicable models</dt><dd>${esc([...new Set((r.rules ?? []).flatMap(x => st.ruleScope?.get(x.id) ?? []))].join(', ') || 'no rule scopes a model yet')}</dd></dl>
          ${linked ? `<table class="pi-table im-table"><thead><tr><th>Rule</th><th>State</th><th>Title</th></tr></thead><tbody>${linked}</tbody></table>` : '<p class="pi-small pi-muted">No rule checks this requirement yet.</p>'}</section></div>
      ${r.definitionRefs?.length ? `<details class="kg-fold"><summary>Definitions in the document (${r.definitionRefs.length})</summary>${r.definitionRefs.map(x => `<blockquote>${esc(x.text)}</blockquote>`).join('')}</details>` : ''}
      ${st.canEdit ? `<p class="pi-section-title">Review (project administrator rights)</p><div class="pi-actions">${r.statementType === 'mandatory' ? `<button type="button" class="pi-btn pi-btn-sm" data-draft="${esc(r.id)}" ${String(st.ai).startsWith('off') ? 'disabled title="AI drafting is off on this server"' : ''}>${icon('insights', 15)} Draft rule with AI</button><button type="button" class="pi-btn pi-btn-sm" data-manual="${esc(r.id)}">Create rule by hand</button>` : ''}
        ${r.statementType === 'mandatory' ? `<select data-capability="${esc(r.id)}" title="Correct the validation capability (needs a basis)"><option value="">Validation capability…</option>${Object.entries(CAP).filter(([k]) => k !== 'not_a_requirement').map(([k, [, l]]) => `<option value="${k}" ${k === r.capability ? 'disabled' : ''}>${esc(l)}</option>`).join('')}</select>` : ''}
        <select data-review="${esc(r.id)}"><option value="">Review…</option><option value="confirmed">Confirm requirement</option><option value="not_applicable">Not applicable</option><option value="rejected">Reject (not a requirement)</option></select></div>
        <p class="pi-small pi-muted">Nothing is approved automatically: a rule drafted here is a draft until it is reviewed and approved.</p>` : '<p class="pi-small pi-muted">Read-only: reviewing requirements and drafting rules need project administrator rights.</p>'}` });
  }

  // ---------------------------------------------------------------- rule library
  async function rules() {
    const [d, cat, audit, eqCat, runs] = await Promise.all([piRequest('/intel/requirements/rules'), piRequest('/intel/requirements/catalogue'), piRequest('/intel/requirements/audit').catch(() => ({ audit: [] })), piRequest('/intel/equipment/catalogue').catch(() => null), piRequest('/intel/requirements/runs').catch(() => ({ runs: [] }))]);
    st.rules = d.rules; st.catalogue = cat; st.mappings = d.mappings; st.audit = audit.audit; st.eqCatalogue = eqCat;
    const last = new Map(); for (const r of runs.runs) if (!last.has(r.ruleId) || last.get(r.ruleId).at < r.at) last.set(r.ruleId, r);
    const state = l => (l.status === 'approved' && l.clarifications?.length ? ['warn', 'Approved · clarification open'] : ['draft', 'pending_review'].includes(l.status) && l.clarifications?.length ? ['warn', 'Requires clarification'] : RULE[l.status] ?? ['unk', l.status]);
    const method = l => (l.select?.target === 'equipment' ? 'Equipment schedule values' : [...new Set((l.checks ?? []).map(c => c.target?.kind === 'property' ? 'IFC property' : c.target?.kind === 'attribute' ? 'IFC attribute' : c.target?.kind === 'mapping' ? 'Mapped property' : c.target?.kind ?? 'check'))].join(', '));
    body.innerHTML = `<section class="pi-panel rq-reg"><header class="pi-panel-head rq-reg-head"><h2>Rule Library <span class="pi-muted pi-small">${d.rules.length} rule${d.rules.length === 1 ? '' : 's'}</span></h2>
      <span class="pi-small pi-muted">Only approved rules give official results. AI drafts stay drafts until a project administrator approves them.</span>${st.canEdit ? '<button type="button" class="pi-btn pi-btn-sm" data-new-rule>New rule</button>' : ''}</header>
      <div class="pi-panel-body flush">${d.rules.length ? `<table class="pi-table rq-table"><thead><tr><th>Rule</th><th>Linked requirement</th><th>Applies to</th><th>Validation method</th><th>Version</th><th>Approval state</th><th>Last execution</th><th></th></tr></thead><tbody>
        ${d.rules.map(r => { const l = r.versions[0], q = st.reqs?.find(x => x.id === l.requirementId), lr = last.get(r.id), old = r.versions.filter(v => v.status === 'superseded').length;
          return `<tr class="rq-row" data-rule="${esc(r.id)}" tabindex="0"><td><b>${esc(r.id)}</b> ${esc(l.title)}${l.origin?.startsWith('ai') ? '<br><span class="pi-small pi-muted">AI-drafted</span>' : ''}</td><td class="pi-small">${l.requirementId ? `${esc(q?.clause ?? l.requirementId)}${q ? `<br><span class="pi-muted">${esc(String(q.title ?? '').slice(0, 60))}</span>` : ''}` : '<span class="pi-muted">none</span>'}</td>
            <td class="pi-small">${esc((l.scope?.models ?? []).join(', ') || 'all models')}<br><span class="pi-muted">${esc((l.select?.entities ?? []).join(', '))}</span></td><td class="pi-small">${esc(method(l))}</td>
            <td class="pi-small">v${esc(l.version)}${old ? `<br><span class="pi-muted">${old} superseded version${old === 1 ? '' : 's'}</span>` : ''}</td><td>${pill(...state(l))}</td>
            <td class="pi-small">${lr ? `${esc(fmtTime(lr.at))}<br><span class="pi-muted">${lr.authoritative ? 'official' : 'preview'} · ${esc(RES[lr.status]?.[1] ?? lr.status)}</span>` : '<span class="pi-muted">never run</span>'}</td><td><button type="button" class="pi-btn pi-btn-sm" data-rule="${esc(r.id)}">${st.canEdit ? 'Open' : 'View'}</button></td></tr>`; }).join('')}</tbody></table>`
        : emptyState({ icon: 'settings', title: 'No rules yet', text: st.canEdit ? 'Create a rule, or draft one from a requirement.' : 'Rules are created by a project administrator.' })}
      <details class="kg-fold rq-maps-fold"><summary>Property mappings (${d.mappings.length})</summary><ul class="pi-list rq-maps">${d.mappings.map(m => `<li><span><b>${esc(m.label)}</b> <span class="pi-muted">(${esc(m.id)})</span><br><span class="pi-small">${m.sources.map(x => `${x.models?.length ? `${esc(x.models.join(', '))}: ` : ''}${esc(targetLabel(x.target))}`).join('; ')}</span></span></li>`).join('') || '<li class="pi-muted pi-small">none</li>'}</ul>
        ${st.canEdit ? '<div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-new-mapping>New property mapping</button></div>' : ''}</details></div></section>`;
    if (st.rule && new URLSearchParams(location.search).get('rule')) openRule(st.rule);
  }
  /** The existing rule editor (unchanged permissions and safeguards), opened on demand in the shared modal. */
  function openRule(id) {
    const r = id ? st.rules.find(x => x.id === id) : null;
    const l = r?.versions[0];
    showModal({ head: `<span class="ws-ic">${icon('settings', 20)}</span><div class="im-title"><b>${esc(l ? `${r.id} · ${l.title}` : 'New rule')}</b><span class="pi-small pi-muted">${l ? `Rule · version ${l.version}${r.versions.length > 1 ? ` of ${r.versions.length}` : ''}` : 'Rule Library'}</span></div>${l ? p2(RULE, l.status) : ''}<button type="button" class="pi-icon-btn" data-mclose aria-label="Close">${icon('close')}</button>`,
      body: `${!st.canEdit ? '<p class="pi-alert pi-tone-info pi-small">Read-only: editing, submitting and approving rules need project administrator rights.</p>' : ''}<div class="rq-editor" data-rq="editor"></div>
        ${r && r.versions.length > 1 ? `<details class="kg-fold"><summary>Version history (${r.versions.length})</summary><table class="pi-table im-table"><tbody>${r.versions.map(v => `<tr><td>v${esc(v.version)}</td><td>${p2(RULE, v.status)}</td><td class="pi-small">${esc(v.decidedBy ?? v.createdBy ?? '')} ${esc(fmtTime(v.decidedAt ?? v.createdAt))}</td><td class="pi-small">${esc(v.note ?? '')}</td></tr>`).join('')}</tbody></table></details>` : ''}` });
    st.rule = id; setUrl();
    editor(l ?? null);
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
    const el = edRoot().querySelector('[data-rq="editor"]');
    if (!el) return;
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
    const el = edRoot().querySelector('[data-rq="editor"]');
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

  // ---------------------------------------------------------------- validation results (latest official result per approved rule)
  /** A result is stale when the rule engine says so or the model was revised after the run: never current evidence then. */
  function staleOf(x) {
    const out = [...(x.stale ?? [])];
    for (const p of x.run?.perModel ?? []) { const m = st.models?.find(y => y.code === p.code); const cur = m?.item?.latestVersion; if (p.applicable && cur?.versionId && p.versionId && cur.versionId !== p.versionId) out.push(`${p.code} has a newer model version (V${cur.versionNumber}; checked V${p.versionNumber})`); }
    return out;
  }
  const kindOf = x => (!x.run ? 'unchecked' : staleOf(x).length ? 'stale' : x.run.status === 'pass' ? 'passed' : x.run.status === 'fail' ? 'failed' : 'unchecked');
  async function results() {
    const [d, rl, ms] = await Promise.all([piRequest('/intel/requirements/results'), piRequest('/intel/requirements/rules').catch(() => ({ rules: [] })), piRequest('/models').catch(() => ({ models: [] }))]);
    st.results = d.results; st.rules = rl.rules; st.models = ms.models;
    const n = d.results.length, by = k => d.results.filter(x => kindOf(x) === k);
    const manual = d.manualReview.length + (d.conflicts?.length ?? 0);
    const failedEls = d.results.filter(x => kindOf(x) === 'failed').reduce((a, x) => a + x.run.totals.failed, 0);
    const sel = st.rfilter ?? null;
    const rows = d.results.filter(x => !sel || kindOf(x) === sel);
    const card = (k, label, v, tone, sub) => `<button type="button" class="ws-kpi ${v ? tone : ''} ${sel === k ? 'active' : ''}" ${k ? `data-rkind="${k}"` : 'data-rmanual'}><span>${esc(label)}</span><b>${v}</b><small>${esc(sub)}</small></button>`;
    body.innerHTML = `<p class="rq-scope pi-small pi-muted">${n} approved rule${n === 1 ? '' : 's'}: each card counts rules (a rule checks one requirement), never elements${manual ? ` · ${manual} requirement${manual === 1 ? '' : 's'} need a manual review instead of a rule` : ''}</p>
      <div class="rq-kpis">${card('passed', 'Passed', by('passed').length, 'ok', `of ${n} approved rules`)}${card('failed', 'Failed', by('failed').length, 'bad', `of ${n} · ${failedEls} failed element${failedEls === 1 ? '' : 's'}`)}${card(null, 'Manual review required', manual, 'warn', 'requirements without a rule')}
        ${card('unchecked', 'Not checked or insufficient evidence', by('unchecked').length, 'warn', `of ${n} approved rules`)}${card('stale', 'Stale results', by('stale').length, 'warn', `of ${n} · not current evidence`)}</div>
      ${d.metadata?.some(m => m.state !== 'ready') ? `<p class="pi-alert pi-tone-info pi-small">${icon('info', 15)} Model metadata is not extracted for ${esc(d.metadata.filter(m => m.state !== 'ready').map(m => `${m.code} (${m.state.replace('_', ' ')})`).join(', '))}: rules that need types, materials, classifications or units report insufficient evidence there.</p>` : ''}
      <section class="pi-panel rq-reg"><header class="pi-panel-head rq-reg-head"><h2>Current validation results <span class="pi-muted pi-small">${rows.length} of ${n}</span></h2>${sel ? '<button type="button" class="pi-link" data-rkind="">clear filter</button>' : ''}<span class="pi-small pi-muted">Latest official run of each approved rule. Previews and earlier runs are in Run History.</span></header>
      <div class="pi-panel-body flush">${rows.length ? `<table class="pi-table rq-table"><thead><tr><th>Rule / requirement</th><th>Applicable model</th><th>Result</th><th>Affected elements</th><th>Model version</th><th>Rule version</th><th>Assessed</th><th></th></tr></thead><tbody>
        ${rows.map(x => { const st0 = staleOf(x), pm = (x.run?.perModel ?? []).filter(p => p.applicable), t = x.run?.totals;
          return `<tr class="rq-row" data-result="${esc(x.rule.id)}" tabindex="0"><td><b>${esc(x.rule.id)}</b> ${esc(x.rule.title)}${x.run?.requirement ? `<br><span class="pi-small pi-muted">${esc(st.reqs?.find(q => q.id === x.run.requirement.id)?.clause ?? x.run.requirement.id)} · ${esc(x.run.requirement.fileName ?? '')}</span>` : ''}</td>
            <td class="pi-small">${esc(pm.map(p => p.code).join(', ') || '—')}</td><td>${x.run ? p2(RES, x.run.status) : pill('unk', 'Not run')}${st0.length ? `<br>${pill('warn', 'Stale')}` : ''}</td>
            <td class="pi-small">${t ? `${t.failed ? `<b>${t.failed}</b> failed` : '0 failed'}${t.insufficient ? ` · ${t.insufficient} insufficient` : ''}<br><span class="pi-muted">of ${t.applicable} applicable</span>` : '—'}</td>
            <td class="pi-small">${esc(pm.map(p => `${p.code} V${p.versionNumber}`).join(', ') || '—')}</td><td class="pi-small">v${esc(x.rule.version)}</td><td class="pi-small">${x.run ? esc(fmtTime(x.run.at)) : '—'}</td><td><button type="button" class="pi-btn pi-btn-sm" data-result="${esc(x.rule.id)}">View</button></td></tr>`; }).join('')}</tbody></table>`
        : emptyState({ icon: 'check', title: n ? 'No result for this filter' : 'No approved rules', text: n ? '' : 'Approve rules in the Rule Library; only approved rules give official results. Nothing has been checked yet.' })}
        ${d.manualReview.length || d.conflicts?.length ? `<details class="kg-fold rq-manual"><summary>Manual review required (${manual}): not validated by a rule</summary><ul class="pi-list rq-trail">
          ${(d.conflicts ?? []).map(c => `<li><span>${pill('warn', 'Conflict')} ${esc(c.note)}<br><span class="pi-small pi-muted">${c.requirements.map(x => esc(x.restricted || !x.text ? x.id : `${x.value}: “${x.text}” (${x.fileName}, ${x.location})`)).join('<br>')}</span><br><span class="pi-small">Next action: the project decides which requirement applies; rules for either side cannot be approved until then.</span></span></li>`).join('')}
          ${d.manualReview.map(r => `<li><span>${methodPill(r.capability)} ${esc(r.title)}<br><span class="pi-small pi-muted">${esc(r.capabilityBasis ?? '')}</span><br><span class="pi-small">Next action: ${esc({ manual_review: 'inspection or a manual check by the responsible party', specialised_capability: 'a specialist check (e.g. an engineering calculation) outside the rule engine', requires_additional_model_data: 'the model author adds the missing information, then the rule can be completed' }[r.capability] ?? 'manual review')}</span></span></li>`).join('')}</ul></details>` : ''}</div></section>`;
    if (st.rule && new URLSearchParams(location.search).get('rule') && d.results.some(x => x.rule.id === st.rule)) void openResult(st.rule);
  }
  /** One approved rule's latest official result in the shared modal: what was checked, expected vs actual, affected elements, versions. */
  async function openResult(ruleId, tab = 'overview') {
    const x = st.results.find(r => r.rule.id === ruleId);
    if (!x) return;
    st.rule = ruleId; setUrl();
    const stale = staleOf(x);
    const head = `<span class="ws-ic ${x.run?.status === 'fail' ? 'bad' : ''}">${icon(x.run?.status === 'fail' ? 'warning' : 'check', 20)}</span><div class="im-title"><b>${esc(x.rule.id)} · ${esc(x.rule.title)}</b><span class="pi-small pi-muted">Validation result · rule v${esc(x.rule.version)}${x.run ? ` · ${x.run.authoritative ? 'official' : 'preview'} run ${esc(fmtTime(x.run.at))}` : ''}</span></div>${x.run ? p2(RES, x.run.status) : pill('unk', 'Not run')}${stale.length ? pill('warn', 'Stale') : ''}<button type="button" class="pi-icon-btn" data-mclose aria-label="Close">${icon('close')}</button>`;
    showModal({ head, body: loadingState() });
    if (!x.run) { st.modal.body(emptyState({ icon: 'info', title: 'Not run yet', text: 'This approved rule has no official result: nothing has been checked.' })); return; }
    const res = await piRequest(`/intel/requirements/runs/${encodeURIComponent(x.run.runId)}/results`);
    if (!st.modal?.isOpen || st.rule !== ruleId) return;
    const bad = res.results.filter(r => ['fail', 'insufficient', 'error'].includes(r.result));
    st.bad = bad; st.elResults = res.results; st.detailRun = x;
    const def = st.rules?.find(r => r.id === x.rule.id)?.versions.find(v => v.version === x.rule.version) ?? null;
    const q = x.run.requirement, models = x.run.perModel.filter(p => p.applicable);
    const count = (list, f) => Object.entries(list.reduce((m, r) => { const k = f(r); m[k] = (m[k] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const tabs = [['overview', 'Overview'], ['elements', `Affected elements (${bad.length})`], ...(bad.length ? [['model', 'Show in model']] : []), ['source', 'Source requirement']];
    st.rtab = tabs.some(t2 => t2[0] === tab) ? tab : 'overview';
    const panes = {
      overview: () => `${stale.length ? `<div class="pi-alert pi-tone-warn pi-small">${icon('warning', 15)} <b>Stale:</b> ${esc(stale.join('; '))}. This result is not current compliance evidence: re-run the approved rule on the current versions.</div>` : ''}
        <div class="im-facts">${[['Result', RES[x.run.status]?.[1] ?? x.run.status], ['Applicable elements', x.run.totals.applicable], ['Failed', x.run.totals.failed], ['Insufficient evidence', x.run.totals.insufficient], ['Model version', models.map(p => `${p.code} V${p.versionNumber}`).join(', ') || '—'], ['Rule version', `v${x.rule.version}`]].map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
        <dl class="ws-qa im-qa"><dt>What was checked</dt><dd>${def ? `${esc((def.select?.entities ?? []).join(', ') || 'elements')}${def.select?.conditions ? ` where ${esc(condText(def.select.conditions))}` : ''}: ${esc((def.checks ?? []).map(checkText).join('; '))}` : esc(x.rule.title)}</dd>
          <dt>Expected</dt><dd>${esc(bad[0]?.expected ?? res.results.find(r => r.expected)?.expected ?? (def?.checks ?? []).map(checkText).join('; ') ?? '—')}</dd>
          <dt>Actual (failed elements)</dt><dd>${bad.length ? count(bad, r => shownValue(r)).map(([v, k]) => `${esc(v)} <span class="pi-muted">(${k})</span>`).join(' · ') : 'every applicable element meets the rule'}</dd>
          <dt>Why it failed</dt><dd>${bad.length ? count(bad, r => r.reason ?? r.result).map(([v, k]) => `${esc(v)} <span class="pi-muted">(${k})</span>`).join('<br>') : '—'}</dd>
          <dt>Responsible</dt><dd>${esc(q?.responsibleRole ?? `Not established by the documents (the ${models.map(p => p.discipline).filter(Boolean).join(' / ')} model author would correct the model)`)}</dd></dl>
        <div class="im-next">${icon('sync', 15)}<span><b>Next action</b> ${bad.length ? `Ask the model author to correct ${bad.filter(b => b.result === 'fail').length} element(s)${bad.some(b => b.result === 'insufficient') ? ` and provide the evidence missing for ${bad.filter(b => b.result === 'insufficient').length}` : ''}; re-run after the next model version. Models are never changed here.` : 'None: every applicable element passes.'}</span></div>
        <p class="pi-small pi-muted">Run ${esc(x.run.runId)} · ${x.run.authoritative ? 'official result (approved rule)' : 'preview'} · executed by ${esc(x.run.executedBy ?? 'not recorded')} · ${esc(fmtTime(x.run.at))}</p>`,
      elements: () => (bad.length ? `<p class="pi-small pi-muted">Elements are identified by model, version and IFC GlobalId. "Show" selects exactly that element; elements without 3D geometry are listed only.</p><div data-rq="elcard"></div>
        <table class="pi-table im-table"><thead><tr><th>Element</th><th>Model</th><th>Result</th><th>Actual</th><th>Expected</th><th>Why</th><th></th></tr></thead><tbody>${bad.slice(0, 300).map(b => `<tr><td><div class="pi-cell-2"><span>${esc(b.name ?? b.globalId)}</span><small class="pi-mono pi-muted">${esc(b.ifcClass)} · ${esc(b.globalId)}</small></div></td><td class="pi-small">${esc(b.code)} V${esc(models.find(p => p.code === b.code)?.versionNumber ?? '?')}</td><td>${p2(RES, b.result)}</td><td class="pi-small">${esc(shownValue(b))}</td><td class="pi-small">${esc(b.expected ?? '')}</td><td class="pi-small">${esc(b.reason ?? '')}</td>
          <td><button type="button" class="pi-btn pi-btn-sm" data-fly="${esc(`${b.code}|${b.globalId}`)}">${icon('zoom', 14)} Show</button></td></tr>`).join('')}</tbody></table>` : '<p class="pi-text-ok">Every applicable element passes.</p>'),
      model: () => `<div class="ws-model"><div class="ws-viewer inv-viewer"></div><div class="ws-vlegend"><span><i style="background:#d92d20"></i>Failed · ${bad.filter(b => b.result === 'fail').length}</span><span><i style="background:#f59e0b"></i>Insufficient evidence · ${bad.filter(b => b.result !== 'fail').length}</span></div><div data-rq="elcard"></div>
        <div class="ws-vbar"><span class="pi-small pi-muted" data-rq="vlabel">Loading the models…</span><span class="ws-vbtns"><button type="button" class="pi-btn pi-btn-sm" data-isolate-bad>${icon('filter', 14)} Isolate affected</button><button type="button" class="pi-btn pi-btn-sm" data-vrestore>Restore visibility</button><button type="button" class="pi-btn pi-btn-sm" data-vfit>Fit affected</button></span></div></div>`,
      source: () => (q ? (q.restricted && !q.text ? '<p class="pi-small pi-muted">The source requirement is in a restricted document.</p>' : `<div class="kg-ev"><div class="pi-small"><b>${esc(q.fileName)}</b> · ${esc(q.location)}</div><blockquote>${esc(q.text)}</blockquote></div>${st.reqs?.find(r => r.id === q.id) ? `<p class="pi-small">Approval of the requirement: ${pill(...approvalOf(st.reqs.find(r => r.id === q.id)).pill)}</p>` : ''}`) : '<p class="pi-small pi-muted">No source requirement is linked to this rule.</p>'),
    };
    st.resultPanes = panes;
    st.modal.render({ head, tabs: tabs.map(([k, l]) => `<button type="button" role="tab" data-rtab="${k}" aria-selected="${st.rtab === k}">${esc(l)}</button>`).join(''), foot: `<span class="im-acts">${bad.length && st.rtab !== 'model' ? `<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-rtab="model">${icon('cube', 15)} Show in model</button>` : ''}</span>` });
    showPane();
  }
  function showPane() {
    if (!st.modal?.isOpen || !st.resultPanes) return;
    for (const b of st.modal.root.querySelectorAll('[data-rtab]')) if (b.getAttribute('role') === 'tab') b.setAttribute('aria-selected', String(b.dataset.rtab === st.rtab));
    if (st.rtab !== 'model') dropPanel();
    st.modal.body(st.resultPanes[st.rtab]());
    if (st.rtab === 'model') {
      const el = st.modal.root.querySelector('.ws-viewer');
      st.panel = mountViewerPanel(el, { levels: false, legend: false, footnote: false, compactTools: true, onSelect: sel => elementCard(sel) });
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
      void highlight();
    }
  }
  /** The validation result of the element selected in the viewer (or from the list): actual vs expected, source, model version. */
  function elementCard(sel) {
    const el = edRoot().querySelector('[data-rq="elcard"]');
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
    if (st.rtab !== 'model') { st.rtab = 'model'; st.pendingFly = { code, globalId }; return showPane(); }
    const v = await st.panel?.ready;
    if (!v) return;
    await v.select(code, globalId);
    v.zoomToSelected();
  }
  async function isolateBad() { const v = await st.panel?.ready; v?.setIsolate?.(true); }
  /** Exactly the failed (red) and insufficient (amber) elements by model and GlobalId; elements without geometry are counted, not guessed. */
  async function highlight() {
    const fail = {}, insuff = {}, all = {};
    for (const b of st.bad ?? []) { ((b.result === 'fail' ? fail : insuff)[b.code] ??= []).push(b.globalId); (all[b.code] ??= []).push(b.globalId); }
    const v = await st.panel?.ready;
    if (!st.panel || !v) return;
    const n = (st.bad ?? []).length;
    st.panel.setHighlight(all, { label: `<b>${n}</b> element${n === 1 ? '' : 's'} fail${n === 1 ? 's' : ''} or lack${n === 1 ? 's' : ''} evidence` });
    v.setLayers?.([{ key: 'failed', color: '#d92d20', byCode: fail }, { key: 'insufficient', color: '#f59e0b', byCode: insuff }].filter(l => Object.keys(l.byCode).length), { isolate: false, dim: true });
    const shown = v.highlightCount?.() ?? n;
    const label = edRoot().querySelector('[data-rq="vlabel"]');
    if (label) label.textContent = shown < n ? `${shown} of ${n} affected elements highlighted; ${n - shown} have no 3D geometry in the loaded model (listed only)` : `${n} affected element${n === 1 ? '' : 's'} highlighted (exact GlobalIds)`;
    if (st.pendingFly) { const f = st.pendingFly; st.pendingFly = null; await v.select(f.code, f.globalId); v.zoomToSelected(); return; }
    const box = n <= 500 ? await v.boxOf?.(all) : null;
    if (box) await v.flyToBox(box); else v.fitHighlight?.();
  }

  // ---------------------------------------------------------------- run history (audit; never mixed with current results)
  async function historyTab() {
    const d = await piRequest('/intel/requirements/runs');
    st.runs = d.runs;
    body.innerHTML = `<section class="pi-panel rq-reg"><header class="pi-panel-head rq-reg-head"><h2>Run History <span class="pi-muted pi-small">${d.runs.length} run${d.runs.length === 1 ? '' : 's'}</span></h2><span class="pi-small pi-muted">An audit of every execution, official and preview. A past run is historical: the current result of each rule is under Current results.</span></header>
      <div class="pi-panel-body flush">${d.runs.length ? `<table class="pi-table rq-table"><thead><tr><th>Run date</th><th>Rule</th><th>Model versions</th><th>Kind</th><th>Result</th><th class="num">Passed</th><th class="num">Failed</th><th class="num">Insuff. / N/A</th><th>Change from previous</th><th>Executed by</th><th class="num">Time</th><th></th></tr></thead><tbody>
      ${d.runs.map(r => `<tr class="rq-row" data-run="${esc(r.runId)}" tabindex="0"><td class="pi-small">${esc(fmtTime(r.at))}</td><td><b>${esc(r.ruleId)}</b> v${r.ruleVersion}<br><span class="pi-small pi-muted">${esc(r.ruleTitle ?? '')}</span></td>
        <td class="pi-small">${r.perModel.map(p => `${esc(p.code)} V${esc(p.versionNumber)}`).join(', ')}</td><td>${r.authoritative ? pill('ok', 'Official') : pill('unk', 'Preview')}</td><td>${p2(RES, r.status)}</td><td class="num">${r.totals.passed}</td><td class="num">${r.totals.failed}</td><td class="num">${r.totals.insufficient} / ${r.totals.notApplicable}</td>
        <td class="pi-small">${r.change ? `${r.change.failed > 0 ? `+${r.change.failed}` : r.change.failed} fail, ${r.change.passed > 0 ? `+${r.change.passed}` : r.change.passed} pass${r.change.models !== r.change.previousModels ? ` · models ${esc(r.change.previousModels)} → ${esc(r.change.models)}` : ''}` : '—'}</td>
        <td class="pi-small">${esc(r.executedBy ?? 'not recorded')}</td><td class="num pi-small">${r.durationMs} ms</td><td><button type="button" class="pi-btn pi-btn-sm" data-run="${esc(r.runId)}">View</button></td></tr>`).join('')}</tbody></table>` : emptyState({ icon: 'history', title: 'No validation runs yet', text: 'No approved rule has been executed for this project.' })}</div></section>`;
  }
  /** A past run in a clearly labelled historical context (its own element results; never presented as current). */
  async function openRun(runId) {
    const r = st.runs?.find(x => x.runId === runId);
    if (!r) return;
    const latest = st.runs.filter(x => x.ruleId === r.ruleId && x.authoritative).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
    const current = latest?.runId === r.runId;
    showModal({ head: `<span class="ws-ic">${icon('history', 20)}</span><div class="im-title"><b>${esc(r.ruleId)} v${esc(r.ruleVersion)} · ${esc(r.ruleTitle ?? '')}</b><span class="pi-small pi-muted">Validation run ${esc(r.runId)} · ${esc(fmtTime(r.at))}</span></div>${pill('unk', current ? 'Latest official run' : 'Historical run')}${p2(RES, r.status)}<button type="button" class="pi-icon-btn" data-mclose aria-label="Close">${icon('close')}</button>`, body: loadingState() });
    const res = await piRequest(`/intel/requirements/runs/${encodeURIComponent(runId)}/results`).catch(error => ({ error }));
    if (!st.modal?.isOpen) return;
    const bad = (res.results ?? []).filter(x => ['fail', 'insufficient', 'error'].includes(x.result));
    st.modal.body(`<div class="im-hist-banner">${pill('unk', current ? 'Latest official run' : 'Historical')}<span>${current ? 'This is the latest official run of this rule; check the Current results tab for staleness against the current model versions.' : `A recorded ${r.authoritative ? 'official' : 'preview'} run, kept for audit. It is not the current result of the rule.`}</span></div>
      <div class="im-facts">${[['Kind', r.authoritative ? 'Official' : 'Preview'], ['Model versions', r.perModel.map(p => `${p.code} V${p.versionNumber}`).join(', ')], ['Rule version', `v${r.ruleVersion}`], ['Passed / failed', `${r.totals.passed} / ${r.totals.failed}`], ['Insufficient / N/A', `${r.totals.insufficient} / ${r.totals.notApplicable}`], ['Executed by', r.executedBy ?? 'not recorded']].map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
      ${r.change ? `<p class="pi-small">Change from the previous run (${esc(r.change.previousRun)}): ${r.change.failed > 0 ? '+' : ''}${r.change.failed} failed, ${r.change.passed > 0 ? '+' : ''}${r.change.passed} passed${r.change.models !== r.change.previousModels ? ` · models ${esc(r.change.previousModels)} → ${esc(r.change.models)}` : ''}</p>` : ''}
      ${res.error ? errorState(res.error) : bad.length ? `<p class="pi-section-title">Elements that failed or lacked evidence in this run (${bad.length})</p><table class="pi-table im-table"><thead><tr><th>Element</th><th>Model</th><th>Result</th><th>Value then</th><th>Why</th></tr></thead><tbody>${bad.slice(0, 300).map(b => `<tr><td><div class="pi-cell-2"><span>${esc(b.name ?? b.globalId)}</span><small class="pi-mono pi-muted">${esc(b.ifcClass)} · ${esc(b.globalId)}</small></div></td><td class="pi-small">${esc(b.code)}</td><td>${p2(RES, b.result)}</td><td class="pi-small">${esc(shownValue(b))}</td><td class="pi-small">${esc(b.reason ?? '')}</td></tr>`).join('')}</tbody></table>` : '<p class="pi-small">Every applicable element passed in this run.</p>'}`);
  }

  async function render() {
    for (const b of host.querySelectorAll('[data-subtab]')) b.setAttribute('aria-selected', String(b.dataset.subtab === st.tab));
    setUrl();
    void actions();
    closeDetail();
    body.innerHTML = loadingState();
    try {
      if (!st.reqs && st.tab !== 'requirements') st.reqs = (await piRequest('/intel/requirements/list')).requirements;
      await ({ requirements, rules, results, history: historyTab })[st.tab]();
    } catch (error) { if (!st.disposed) body.innerHTML = errorState(error); }
  }

  async function onClick(event) {
    const t = event.target.closest('button, tr[data-req], tr[data-result], tr[data-rule], tr[data-run]');
    if (!t) return;
    if (t.dataset.subtab) { st.tab = t.dataset.subtab; return render(); }
    if (t.dataset.req) return openRequirement(t.dataset.req);
    if (t.dataset.result) return openResult(t.dataset.result);
    if (t.dataset.run) return openRun(t.dataset.run);
    if (t.dataset.rtab) { st.rtab = t.dataset.rtab; const f = st.modal?.root.querySelector('.im-foot .pi-btn-primary'); if (f) f.hidden = st.rtab === 'model'; return showPane(); }
    if (t.dataset.kpicap !== undefined) { st.filters.group = st.filters.group === t.dataset.kpicap ? undefined : t.dataset.kpicap; return requirements(); }
    if (t.dataset.rkind !== undefined) { st.rfilter = t.dataset.rkind && st.rfilter !== t.dataset.rkind ? t.dataset.rkind : null; return results(); }
    if (t.dataset.rmanual !== undefined) { const d = body.querySelector('.rq-manual'); if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return; }
    if (t.dataset.vrestore !== undefined) { const v = await st.panel?.ready; v?.setIsolate?.(false); st.panel?.isolate('all'); return highlight(); }
    if (t.dataset.vfit !== undefined) return highlight();
    if (t.dataset.fly) { const [code, gid] = t.dataset.fly.split('|'); return flyTo(code, gid); }
    if (t.dataset.isolateBad !== undefined) return isolateBad();
    if (t.dataset.act === 'extract') { if (await run(() => piRequest('/intel/requirements/extract', { method: 'POST', body: {} }), t)) return render(); return; }
    if (t.dataset.act === 'metadata') { if (await run(() => piRequest('/intel/requirements/metadata', { method: 'POST', body: {} }), t)) void actions(); return; }
    if (t.dataset.act === 'run') { if (await run(() => piRequest('/intel/requirements/runs', { method: 'POST', body: {} }), t)) { st.tab = 'results'; return render(); } return; }
    if (t.dataset.draft) { if (await run(async () => { const d = await piRequest('/intel/requirements/rules/draft', { method: 'POST', body: { requirementId: t.dataset.draft } }); if (!d.drafted) throw new Error(`No rule drafted (${(CAP[d.capability]?.[1] ?? d.capability)}): ${d.reasons.join('; ')}`); st.rule = d.rule.id; }, t)) { const id = st.rule; closeDetail(); st.tab = 'rules'; await render(); return openRule(id); } return; }
    if (t.dataset.manual) { const r = st.reqs.find(x => x.id === t.dataset.manual); closeDetail(); st.tab = 'rules'; st.rule = null; await render(); openRule(null); return editor({ title: r.title, requirementId: r.id, severity: 'mandatory', scope: { models: [], disciplines: [] }, select: { entities: r.entities ?? [], unknownCondition: 'insufficient' }, checks: [{ target: r.propertyRef ? { kind: 'property', level: 'any', pset: r.propertyRef.pset, name: r.propertyRef.name } : null, operator: 'not_empty', missing: 'fail' }], clarifications: [], status: 'new' }); }
    if (t.dataset.rule) { st.resolutions = []; return openRule(t.dataset.rule); }
    if (t.dataset.newRule !== undefined) { st.resolutions = []; return openRule(null); }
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
        edRoot().querySelector('[data-rq="preview"]').innerHTML = `<div class="pi-alert pi-tone-info"><b>Preview, not an official result.</b> ${p2(RES, p.run.status)} · applicable ${p.run.totals.applicable}, pass ${p.run.totals.passed}, fail ${p.run.totals.failed}, insufficient ${p.run.totals.insufficient}, not applicable ${p.run.totals.notApplicable}${p.run.totals.errors ? `, errors ${p.run.totals.errors}` : ''} (${p.run.durationMs} ms)</div>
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
      if (await run(() => piRequest(`/intel/requirements/requirements/${t.dataset.capability}`, { method: 'PUT', body: { capability: t.value, note } }))) { closeDetail(); return render(); }
      return;
    }
    if (t.dataset.review && t.value) { if (await run(() => piRequest(`/intel/requirements/requirements/${t.dataset.review}`, { method: 'PUT', body: { reviewStatus: t.value } }))) { closeDetail(); return render(); } }
  }
  host.addEventListener('click', e => { if (!st.disposed) void onClick(e); });
  host.addEventListener('change', e => { if (!st.disposed) void onChange(e); });
  host.addEventListener('keydown', e => { const r = e.target.closest('tr[data-req], tr[data-rule], tr[data-result], tr[data-run]'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); } });
  void render();
  return { destroy() { st.disposed = true; clearTimeout(st.poll); closeDetail(); dropPanel(); } };
}
