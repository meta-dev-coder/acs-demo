/**
 * Data & Mapping › Reconciliation (Phase 2.2): what was checked against the actual VTT dataset in ACC, and what remains
 * simulated. Sources inspected, documents parsed, IFC elements extracted, model checks, coordination findings, the
 * per-record reconciliation report (with evidence), and the confirmations still outstanding. The dataset switch opens
 * the original Riverside demonstration or the VTT-reconciled one (separate projects; nothing is mixed).
 */
import { piRequest } from '../ui/api.js';
import { esc, icon } from '../ui/dom.js';
import { emptyState, errorState, loadingState, panel, pill, segmented } from '../ui/components.js';
import { appendEvidence, viewOnModelHref } from '../ui/evidence.js';

const KIND_OF = { '01': 'activity', '02': 'deliverable', '03': 'review', '04': 'issue', '05': 'procurement', '06': 'designInput', '07': 'auditFinding', '08': 'modellingTask', '09': 'prerequisite' };
const CLASS_TONE = { 'Supported by VTT information': 'ok', 'Supported by ACC metadata': 'ok', 'Derived from model or document analysis': 'ok', 'Simulated workflow record': 'warn', 'Inconsistent with source data': 'bad', 'Unverified (evidence unavailable)': 'unk' };
const RESULT_TONE = { Fail: 'bad', Pass: 'ok', 'Manual review': 'unk', Informational: 'info' };

export function renderReconciliation(body, { app, drawer }) {
  const st = { data: null, register: '', cls: '' };
  body.innerHTML = loadingState('Reading the reconciliation…');

  function datasetSwitch(d) {
    const orig = d.fixtures.find(f => f.id === 'riverside'), vtt = d.fixtures.find(f => f.id === 'vtt');
    const current = app.project?.fixture === 'vtt' ? 'vtt' : app.project?.fixture === 'riverside' ? 'riverside' : '';
    return `<div class="rc-switch"><span class="pi-small pi-muted">Dataset</span>${segmented([['riverside', 'Original Riverside demonstration'], ['vtt', 'VTT-reconciled demonstration']], current, 'data-dataset')}
      <span class="pi-small pi-muted">${vtt?.loaded ? '' : 'The VTT-reconciled dataset loads into its own project.'}${orig?.loaded ? '' : ' The original loads into its own project.'}</span></div>`;
  }

  function render() {
    const d = st.data;
    if (!d.available) {
      body.innerHTML = `${datasetSwitch(d)}${panel({ title: 'Data reconciliation', iconName: 'check', body: emptyState({ icon: 'check', title: d.hasDataset ? 'This project is not the VTT-reconciled dataset' : 'No reconciled dataset',
        text: d.hasDataset ? `${app.project?.name ?? 'This project'} keeps its own records. Open the VTT-reconciled demonstration to see what was checked against the actual VTT dataset in ACC.` : 'Run tools/pi-vtt-extract.mjs and tools/pi-vtt-reconcile.mjs to build it.',
        actions: d.hasDataset ? '<button type="button" class="pi-btn pi-btn-primary pi-btn-sm" data-dataset="vtt">Open the VTT-reconciled demonstration</button>' : '' }) })}`;
      return;
    }
    const s = d.summary, live = d.live, byProv = live.byProvenance;
    const actual = (byProv.VTT_SOURCE ?? 0) + (byProv.VTT_DOCUMENT ?? 0) + (byProv.LIVE_ACC ?? 0) + (byProv.COMPUTED_FINDING ?? 0);
    const unverified = d.report.filter(r => r.classification === 'Unverified (evidence unavailable)').length;
    const registers = [...new Set(d.report.map(r => r.register))];
    const classes = [...new Set(d.report.map(r => r.classification))];
    const rows = d.report.filter(r => (!st.register || r.register === st.register) && (!st.cls || r.classification === st.cls));
    body.innerHTML = `${datasetSwitch(d)}
      <div class="rc-stats">${[
        ['Sources inspected', s.sourcesInspected, `${s.documentsParsed} parsed (PDF, xlsx, IFC)`, 'folder', ''],
        ['IFC elements extracted', s.ifcElements.toLocaleString(), `${s.componentsInventoried.toLocaleString()} components inventoried`, 'cube', ''],
        ['Model checks', s.checks, `${s.checksFailing} fail · ${s.checksManual} manual review`, 'check', 'bad'],
        ['Coordination findings', s.coordination.verified.toLocaleString(), `verified · ${s.coordination.structural} structural · ${s.coordination.inRegister} in register`, 'hub', 'warn'],
        ['From actual sources', actual, `of ${live.records} records (VTT, ACC, computed)`, 'link', 'ok'],
        ['Simulated workflow', byProv.SIMULATED_WORKFLOW ?? 0, `records · ${unverified} report rows unverified`, 'event', 'warn'],
        ['Confirmations outstanding', live.mappingConfirmationsOutstanding + live.scheduleMatchesToConfirm, `${live.modelMappingsConfirmed} model mappings confirmed`, 'warning', 'warn'],
      ].map(([label, value, sub, ic, tone]) => `<div class="rc-stat ${tone}"><span class="rc-stat-ic">${icon(ic, 18)}</span><div><b>${esc(value)}</b><span>${esc(label)}</span><small>${esc(sub)}</small></div></div>`).join('')}</div>
      <div class="rc-grid">
        ${panel({ title: `Sources inspected (${d.sources.length})`, iconName: 'folder', bodyCls: 'flush pi-panel-scroll', cls: 'rc-sources', body: `<table class="pi-table"><thead><tr><th>File</th><th>ACC</th><th>Read</th><th>Information</th></tr></thead><tbody>
          ${d.sources.map(x => `<tr><td><div class="pi-cell-2"><span class="pi-ellipsis" title="${esc(x.fileName)}">${esc(x.fileName)}</span><small>${esc(x.documentType ?? '')} · ${esc(x.discipline ?? '—')}</small></div></td>
            <td class="pi-small">V${esc(x.accVersion ?? '?')}</td><td>${pill(/^parsed/.test(x.extraction ?? '') ? 'ok' : /^listed/.test(x.extraction ?? '') ? 'info' : 'unk', (x.extraction ?? '—').replace(/ \(.*$/, ''))}<br><small class="pi-muted">${esc(/\((.*)\)/.exec(x.extraction ?? '')?.[1] ?? '')}</small></td>
            <td class="pi-small"><div class="rc-info">${esc(x.information ?? '')}${x.limitations?.length ? `<br><span class="pi-text-warn">${esc(x.limitations.join(' '))}</span>` : ''}</div></td></tr>`).join('')}</tbody></table>` })}
        ${panel({ title: `Model checks (${d.checks.length})`, iconName: 'check', bodyCls: 'flush pi-panel-scroll', cls: 'rc-checks', body: `<table class="pi-table pi-table-click"><thead><tr><th>Check</th><th>Model</th><th>Result</th><th class="num">Failing</th><th>Source</th></tr></thead><tbody>
          ${d.checks.map(c => `<tr data-check="${esc(c.checkId)}"><td><div class="pi-cell-2"><span>${esc(c.title)}</span><small>${esc(c.checkId)}${c.kind.startsWith('Data-quality') ? ' · not a VTT requirement' : ''}</small></div></td>
            <td>${esc(c.model)} V${esc(c.modelVersionNumber)}</td><td>${pill(RESULT_TONE[c.result] ?? 'unk', c.result)}</td><td class="num">${c.failing ? `${c.failing.toLocaleString()} / ${c.applicable.toLocaleString()}` : '—'}</td>
            <td class="pi-small">${c.sourceDocument ? `p${c.page}` : 'platform'}</td></tr>`).join('')}</tbody></table>` })}
        ${panel({ title: 'Coordination check (computed, unreviewed)', iconName: 'hub', bodyCls: 'flush', cls: 'rc-clash', body: `<table class="pi-table"><thead><tr><th>Rule</th><th class="num">Candidates</th><th class="num">Verified</th><th class="num">Clearance</th><th class="num">Structural</th><th class="num">Support contact</th></tr></thead><tbody>
          ${d.clashRules.map(r => `<tr><td>${esc(r.label)}</td><td class="num">${(r.candidates ?? 0).toLocaleString()}</td><td class="num">${r.verified_intersection ?? 0}</td><td class="num">${r.clearance ?? 0}</td><td class="num">${r.structural_intersection ?? 0}</td><td class="num">${r.possible_support_contact ?? 0}</td></tr>`).join('')}</tbody></table>
          <p class="pi-small pi-muted rc-note">Exact triangle intersection on the converted IFC geometry. Bounding-box overlap alone is never a finding. Opening elements carry no geometry, so a structural intersection's opening status is not verifiable. Severity, owners and dates in the register are simulated.</p>` })}
        ${panel({ title: 'Outstanding confirmations', iconName: 'warning', cls: 'rc-confirm', body: `<ul class="pi-list">
          <li><span>Activity ↔ model proposals awaiting confirmation</span><b>${live.mappingConfirmationsOutstanding}</b><button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-subtab="model">Review</button></li>
          <li><span>Activities with no model coverage (not modelled in VTT)</span><b>${live.activitiesWithoutModelCoverage}</b></li>
          <li><span>Device schedule ↔ IFC matches needing confirmation</span><b>${live.scheduleMatchesToConfirm}</b></li>
          <li><span>Deliverables linked to the exact ACC file</span><b>${live.fileMappings}</b></li>
          <li><span>Findings on a model version that is no longer current</span><b class="${live.stale.length ? 'pi-text-warn' : ''}">${live.stale.length}</b></li></ul>` })}
      </div>
      ${panel({ title: `Reconciliation report (${rows.length} of ${d.report.length})`, iconName: 'clipboard', bodyCls: 'flush pi-panel-scroll', cls: 'rc-report',
        actions: `<select data-rc="register" aria-label="Register"><option value="">All registers</option>${registers.map(r => `<option ${st.register === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>
          <select data-rc="cls" aria-label="Classification"><option value="">All classifications</option>${classes.map(c => `<option ${st.cls === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`,
        body: `<table class="pi-table pi-table-click rc-table"><thead><tr><th>Record</th><th>Was</th><th>Actual source</th><th>Discrepancy → correction</th><th>Classification</th></tr></thead><tbody>
        ${rows.map(r => `<tr data-record="${esc(r.register.slice(0, 2))}|${esc(r.recordId)}"><td><div class="pi-cell-2"><span class="pi-id">${esc(r.recordId)}</span><small>${esc(r.register)}</small></div></td>
          <td class="pi-small"><div class="rc-info">${esc(r.existingValue)}</div></td><td class="pi-small"><div class="rc-info">${esc(r.actualSource)}</div></td>
          <td class="pi-small"><div class="rc-info">${esc(r.discrepancy)} <b>→</b> ${esc(r.correction)}</div></td><td>${pill(CLASS_TONE[r.classification] ?? 'unk', r.classification)}</td></tr>`).join('')}</tbody></table>` })}`;
  }

  function openCheck(id) {
    const c = st.data.checks.find(x => x.checkId === id);
    if (!c) return;
    drawer.open({ title: c.title, subtitle: `${c.checkId} · ${c.model} V${c.modelVersionNumber}`, width: 560, body: `
      <div class="pi-row" style="margin-bottom:10px">${pill(RESULT_TONE[c.result] ?? 'unk', c.result)} ${pill(c.kind.startsWith('Data-quality') ? 'warn' : 'info', c.kind)}</div>
      <dl class="pi-dl"><dt>Requirement</dt><dd>${esc(c.requirementId ?? '—')}</dd>${c.sourceDocument ? `<dt>Source</dt><dd>${esc(c.sourceDocument)}, page ${esc(c.page)}<br><span class="pi-small pi-muted">"${esc(c.sourceText)}"</span></dd>` : `<dt>Why</dt><dd>${esc(c.why ?? '')}</dd>`}
        <dt>Element types</dt><dd>${esc((c.elementTypes ?? []).join(', ') || '—')}</dd><dt>Expected</dt><dd>${esc(c.expected ?? '—')}</dd><dt>Actual</dt><dd>${esc(c.actual ?? '—')}</dd>
        <dt>Elements</dt><dd>${c.applicable.toLocaleString()} applicable · ${c.passing.toLocaleString()} passing · <b>${c.failing.toLocaleString()} failing</b></dd><dt>Method</dt><dd>${esc(c.method ?? '—')}</dd>
        <dt>Model version</dt><dd><code>${esc(c.modelVersionId)}</code></dd><dt>Checked</dt><dd>${esc(c.checkedAt)}</dd>
        ${c.failingSample?.length ? `<dt>Failing (sample)</dt><dd>${c.failingSample.map(g => `<code>${esc(g)}</code>`).join('<br>')}</dd>` : ''}</dl>` });
  }

  async function load() {
    try { st.data = await piRequest('/intel/reconciliation'); } catch (error) { body.innerHTML = errorState(error); return; }
    render();
  }
  body.onclick = event => {
    const t = event.target.closest('button, tr[data-check], tr[data-record]');
    if (!t) return;
    if (t.dataset.dataset) {
      const f = st.data.fixtures.find(x => x.id === t.dataset.dataset);
      if (!f || app.project?.fixture === f.id) return;
      if (f.loaded) return app.switchProject(f.projectId);
      t.disabled = true;
      void piRequest(`/intel/fixtures/${f.id}/load`, { method: 'POST' }).then(r => app.switchProject(r.project.id));
      return;
    }
    if (t.dataset.check) return openCheck(t.dataset.check);
    if (t.dataset.record) {
      const [reg, id] = t.dataset.record.split('|');
      const r = st.data.report.find(x => x.register.startsWith(reg) && x.recordId === id);
      const kind = KIND_OF[reg];
      const el = drawer.open({ title: `${id} · ${r.register}`, subtitle: r.classification, width: 600, body: `
        <dl class="pi-dl"><dt>Was</dt><dd>${esc(r.existingValue)}</dd><dt>Actual source</dt><dd>${esc(r.actualSource)}</dd><dt>Discrepancy</dt><dd>${esc(r.discrepancy)}</dd>
          <dt>Correction</dt><dd>${esc(r.correction)}</dd><dt>Evidence</dt><dd class="pi-small">${esc(r.evidence)}</dd></dl>
        ${['issue', 'auditFinding'].includes(kind) && /^[A-Z]{2}-\d+$/.test(id) ? `<div class="pi-actions"><a class="pi-btn pi-btn-sm" href="${viewOnModelHref(kind, id)}">${icon('cube', 15)} View on model</a></div>` : ''}` });
      if (kind && kind !== 'prerequisite' && /^[A-Z]+-\d+$/.test(id)) void appendEvidence(el.querySelector('.pi-drawer-body') ?? el, kind, id);
    }
  };
  body.onchange = event => {
    const t = event.target;
    if (t.dataset.rc) { st[t.dataset.rc] = t.value; render(); }
  };
  void load();
}
