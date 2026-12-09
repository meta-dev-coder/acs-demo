/**
 * Phase 5.4: the report preview (one overlay for every template, opened from Ask the Twin, a hub's "Generate report"
 * or the report history). It shows the report exactly as assembled (summary, KPIs, charts, tables, comparison,
 * snapshots, action register, limitations, evidence) and edits it only by making a NEW revision on the server:
 *
 *   title / narrative   user text, labelled "user-edited" (figures never change)
 *   sections            include / exclude, reorder
 *   filters             period, disciplines, floor → the data is collected again
 *   model view          a real capture of the viewer (current view or a record's elements), then the user's view restored
 *   exports             PDF · Excel · Word for the shown revision; communication drafts with those files attached
 */
import { PI_API, piRequest, getActiveProject } from '../ui/api.js';
import { esc, fmtBytes, icon } from '../ui/dom.js';
import { createDrawer } from '../ui/components.js';
import { openCommDraft } from './commEditor.js';
import './reports.css';

const STATUS_TONE = { BLOCKED: 'bad', AT_RISK: 'warn', INSUFFICIENT_EVIDENCE: 'unk', PASSES: 'ok' };
const BAR = { BLOCKED: '#d92d20', AT_RISK: '#f59e0b', INSUFFICIENT_EVIDENCE: '#98a2b3', PASSES: '#16a34a' };
const DISCIPLINES = ['Electrical', 'Mechanical', 'Plumbing', 'Structural', 'Architecture', 'Fire Protection'];
const SECTION_NAMES = { readinessSummary: 'Construction readiness', readinessByDiscipline: 'Readiness by discipline', criticalActivities: 'Activities requiring intervention', outstandingPrerequisites: 'Outstanding prerequisites', forecastLate: 'Forecast-late deliveries',
  outstandingReviews: 'Outstanding reviews', deliveryRegister: 'Delivery register', overdueDeliverables: 'Overdue deliverables', atRiskDeliverables: 'At-risk deliverables', upcomingDeliverables: 'Upcoming deliverables', acknowledgements: 'Acknowledgements', providersReceivers: 'Providers and receivers',
  informationDependencies: 'Information dependencies', informationExchanges: 'Information exchanges', coordinationReviews: 'Critical coordination reviews', coordinationFindings: 'Coordination findings', meetingAgenda: 'Meeting agenda', documentVersions: 'Document versions',
  modelInventory: 'Model inventory', modelFindings: 'Model quality findings', validationSummary: 'Validation summary', staleValidation: 'Stale validation', failedElements: 'Failed elements', requirementCompliance: 'Requirement compliance', manualReview: 'Manual review', acceptance: 'Acceptance',
  equipmentCompleteness: 'Equipment completeness', equipmentGaps: 'Equipment gaps', applicableDeviceDiscrepancy: 'Applicable-device discrepancy', scheduleVsModel: 'Schedule vs model', engineeringInputs: 'Engineering inputs', technicalClarification: 'Technical clarification',
  modellingTasks: 'Modelling tasks', modelCorrections: 'Model corrections', elementValidationExport: 'Element validation export', governance: 'Governance', changesSinceSnapshot: 'Changes since the previous assessment' };
const DRAFTS = [['report_distribution', 'Report distribution'], ['management_escalation', 'Management escalation'], ['coordination_review', 'Coordination review request'], ['agenda', 'Meeting agenda'], ['meeting_invitation', 'Meeting invitation']];
const fileUrl = f => `${PI_API}/intel/reports/files/${f.fileId}?project=${encodeURIComponent(getActiveProject() ?? '')}`;
const ROWS = 60;

let current = null; // one preview at a time

/** Opens report `id` (latest or `revision`). `visual`: Ask the Twin's viewer executor (for model views). */
export async function openReportPreview(id, { revision = null, visual = null, onRevision = null } = {}) {
  current?.close();
  const scrim = document.createElement('div');
  scrim.className = 'rp-scrim';
  scrim.innerHTML = '<div class="rp" role="dialog" aria-modal="true" aria-label="Report preview"><div class="pi-state"><div class="pi-spinner"></div><p>Loading the report…</p></div></div>';
  document.body.append(scrim);
  const box = scrim.querySelector('.rp');
  const drawer = createDrawer();
  const st = { r: null, busy: false, msg: '', show: {} };
  const close = () => { scrim.remove(); document.removeEventListener('keydown', key); if (current?.scrim === scrim) current = null; };
  const key = e => { if (e.key === 'Escape' && !document.querySelector('.pi-drawer, .rp-confirm-scrim')) close(); };
  document.addEventListener('keydown', key);
  current = { scrim, close };

  async function load(rev = null) { st.r = (await piRequest(`/intel/reports/${encodeURIComponent(id)}${rev ? `?revision=${rev}` : ''}`)).report; }
  async function revise(change, note) {
    st.busy = true; render(`${note}…`);
    try { st.r = (await piRequest(`/intel/reports/${encodeURIComponent(id)}/revise`, { method: 'POST', body: { change } })).report; onRevision?.(st.r); render(`Revision ${st.r.revision}: ${st.r.provenance.reason}.`); }
    catch (error) { render(`Not changed: ${error.message}`); }
    finally { st.busy = false; }
  }

  // ---------------------------------------------------------------- rendering
  const cell = (c, row) => {
    const v = row[c.key];
    if (v === null || v === undefined || v === '') return '<span class="pi-muted">—</span>';
    if (c.type === 'status' && row._status) return `<span class="pi-status sm ${STATUS_TONE[row._status] ?? 'unk'}">${esc(v)}</span>`;
    return esc(`${v}${c.unit ? ` ${c.unit}` : ''}`);
  };
  function table(tb, sid) {
    const n = st.show[sid] ?? ROWS;
    const rows = tb.rows.slice(0, n);
    return `<div class="rp-twrap"><table class="pi-table rp-table"><thead><tr>${tb.columns.map(c => `<th>${esc(c.label)}${c.unit ? ` (${esc(c.unit)})` : ''}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${tb.columns.map(c => `<td>${cell(c, r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${tb.rows.length > n ? `<button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-more="${esc(sid)}">Show ${Math.min(ROWS, tb.rows.length - n)} more of ${tb.rows.length - n}</button>` : ''}${tb.truncated ? `<p class="pi-small pi-muted">${tb.rows.length} of ${tb.total} rows collected (export limit).</p>` : ''}`;
  }
  function chart(c) {
    const vals = c.bars.map(b => b.value ?? (b.stack ?? []).reduce((n, x) => n + x.value, 0));
    const max = Math.max(1, ...vals);
    const keys = [...new Map(c.bars.flatMap(b => (b.stack ?? []).map(s => [s.key, s.label ?? s.key]))).entries()];
    return `<figure class="rp-chart"><figcaption>${esc(c.title)}</figcaption>${c.bars.map((b, i) => `<div class="rp-bar"><span>${esc(b.label)}</span><div class="rp-track">${b.stack ? b.stack.map(s => `<i style="width:${(s.value / max) * 100}%;background:${BAR[s.key] ?? '#2f80ed'}" title="${esc(`${s.label ?? s.key}: ${s.value}`)}"></i>`).join('') : `<i style="width:${(vals[i] / max) * 100}%;background:${BAR[b.status] ?? '#2f80ed'}"></i>`}</div><b>${vals[i]}</b></div>`).join('')}
      ${keys.length ? `<div class="rp-legend">${keys.map(([k, l]) => `<span><i style="background:${BAR[k] ?? '#2f80ed'}"></i>${esc(l)}</span>`).join('')}</div>` : ''}</figure>`;
  }
  function section(s) {
    const body = s.empty ? `<p class="rp-empty">${esc(s.empty)}</p>`
      : `${s.metrics?.length ? `<div class="rp-kpis">${s.metrics.map(m => `<div class="rp-kpi ${m.status ? `t-${m.status}` : ''}"><b>${esc(m.value)}</b><span>${esc(m.label)}</span></div>`).join('')}</div>` : ''}
        ${st.r.scope.includeCharts !== false && s.chart?.bars?.length ? chart(s.chart) : ''}${st.r.scope.includeCharts !== false && s.chart2?.bars?.length ? chart(s.chart2) : ''}
        ${s.items?.length ? `<ul class="rp-items">${s.items.map(x => `<li>${esc(typeof x === 'string' ? x : JSON.stringify(x))}</li>`).join('')}</ul>` : ''}
        ${s.table?.rows?.length ? table(s.table, s.id) : ''}${s.table2?.rows?.length ? `<h4>${esc(s.table2.title ?? '')}</h4>${table(s.table2, `${s.id}:2`)}` : ''}`;
    return `<section class="rp-sec" id="rp-${esc(s.id)}"><h2>${esc(s.title)}</h2>
      ${s.narrative?.text ? `<p class="rp-narr">${esc(s.narrative.text)}${s.narrative.userEdited ? ' <span class="pi-tag">user-edited</span>' : ''}</p>` : ''}${body}
      ${(s.limitations ?? []).map(l => `<p class="rp-note">${icon('info', 12)} ${esc(l)}</p>`).join('')}</section>`;
  }
  function render(msg = st.msg) {
    st.msg = msg;
    const r = st.r;
    const files = (r.files ?? []).filter(f => f.format !== 'png' && f.revision === r.revision);
    const order = r.scope.sections;
    const optional = [...new Set([...Object.keys(SECTION_NAMES)].filter(x => !order.includes(x)))];
    const es = r.executiveSummary;
    box.innerHTML = `<header class="rp-head">
        <div class="rp-title"><span class="rp-brand">${icon('assignment', 18)} Report</span><input data-title value="${esc(r.title)}" aria-label="Report title" ${st.busy ? 'disabled' : ''}>
          <small>${esc(r.project.name)} · ${esc(r.id)} · <select data-rev aria-label="Revision">${(r.revisions ?? [{ revision: r.revision }]).map(x => `<option value="${x.revision}" ${x.revision === r.revision ? 'selected' : ''}>revision ${x.revision}</option>`).join('')}</select>
          · ${esc(r.assessment?.date ? `assessment ${r.assessment.date}` : '')}${r.assessment?.horizon ? ` · ${esc(r.assessment.horizon)}` : ''} · generated ${esc(String(r.generatedAt).slice(0, 16).replace('T', ' '))} UTC</small></div>
        <div class="rp-head-acts">${['pdf', 'xlsx', 'docx'].map(f => { const have = files.find(x => x.format === f); return have ? `<a class="pi-btn pi-btn-sm" href="${fileUrl(have)}" download>${icon('download', 14)} ${f === 'xlsx' ? 'Excel' : f === 'docx' ? 'Word' : 'PDF'} <small>${fmtBytes(have.bytes)}</small></a>` : `<button type="button" class="pi-btn pi-btn-sm" data-export="${f}">${icon('download', 14)} ${f === 'xlsx' ? 'Excel' : f === 'docx' ? 'Word' : 'PDF'}</button>`; }).join('')}
          <span class="rp-drafts"><select data-dtype aria-label="Draft type">${DRAFTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-draft>${icon('mail', 14)} Draft email</button></span>
          <button type="button" class="pi-icon-btn" data-close aria-label="Close">${icon('close')}</button></div></header>
      <div class="rp-main">
        <aside class="rp-side">
          <h3>Sections</h3><ol class="rp-seclist">${order.map((sid, i) => `<li><a href="#rp-${esc(sid)}">${esc(SECTION_NAMES[sid] ?? sid)}</a><span><button type="button" data-up="${i}" ${i === 0 || st.busy ? 'disabled' : ''} aria-label="Move up">▲</button><button type="button" data-down="${i}" ${i === order.length - 1 || st.busy ? 'disabled' : ''} aria-label="Move down">▼</button><button type="button" data-rm="${esc(sid)}" ${order.length < 2 || st.busy ? 'disabled' : ''} aria-label="Remove section">✕</button></span></li>`).join('')}</ol>
          <label class="pi-field">Add section<select data-add><option value="">—</option>${optional.map(x => `<option value="${x}">${esc(SECTION_NAMES[x])}</option>`).join('')}</select></label>
          <h3>Scope</h3>
          <label class="pi-field">Horizon<select data-period><option value="">project setting</option>${['7d', '2w', '4w', '6w'].map(p => `<option value="${p}" ${r.scope.period === p ? 'selected' : ''}>${{ '7d': 'next week', '2w': 'two weeks', '4w': 'four weeks', '6w': 'six weeks' }[p]}</option>`).join('')}</select></label>
          <fieldset class="rp-disc"><legend>Disciplines</legend>${DISCIPLINES.map(d => `<label><input type="checkbox" data-disc="${d}" ${r.scope.disciplines.includes(d) ? 'checked' : ''}>${d}</label>`).join('')}</fieldset>
          <label class="pi-field">Floor<input data-storey value="${esc(r.scope.storey ?? '')}" placeholder="e.g. Level_02"></label>
          <button type="button" class="pi-btn pi-btn-sm" data-rescope ${st.busy ? 'disabled' : ''}>${icon('sync', 14)} Apply (new revision)</button>
          <h3>Content</h3>
          <label class="rp-check"><input type="checkbox" data-opt="includeEvidence" ${r.scope.includeEvidence !== false ? 'checked' : ''}> Evidence appendix</label>
          <label class="rp-check"><input type="checkbox" data-opt="includeCharts" ${r.scope.includeCharts !== false ? 'checked' : ''}> Charts</label>
          <label class="pi-field">Summary<select data-len><option value="standard" ${r.scope.summaryLength !== 'short' ? 'selected' : ''}>standard</option><option value="short" ${r.scope.summaryLength === 'short' ? 'selected' : ''}>short</option></select></label>
          <label class="pi-field">Audience<select data-aud>${['project team', 'management', 'design team', 'contractor'].map(a => `<option ${r.scope.audience === a ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
          <h3>Model view</h3>
          <label class="pi-field">Record<select data-snaprec><option value="">current model view</option>${snapRecords(r).map(x => `<option value="${esc(x.kind)}:${esc(x.id)}">${esc(x.id)} · ${esc(x.label)}</option>`).join('')}</select></label>
          <button type="button" class="pi-btn pi-btn-sm" data-snap ${st.busy ? 'disabled' : ''}>${icon('cube', 14)} Add model view</button>
          <p class="pi-small pi-muted">A capture of the viewer; your own view is restored afterwards.</p>
        </aside>
        <article class="rp-doc">
          ${st.msg ? `<p class="rp-msg">${esc(st.msg)}</p>` : ''}
          ${r.project.demoData ? '<p class="rp-demo"><b>Demonstration data</b> This project contains simulated workflow and/or synthetic records: figures describe a demonstration dataset, not real project events.</p>' : ''}
          <p class="rp-mode">${r.mode === 'ai-assisted' ? `${icon('spark', 13)} AI-assisted narrative over deterministic data` : `${icon('info', 13)} Deterministic report: no AI; every figure comes from the platform's engines`} · ${esc(r.templateVersion)}</p>
          <section class="rp-sec"><h2>Executive summary ${es.userEdited ? '<span class="pi-tag">user-edited</span>' : ''}</h2>
            <textarea data-narr rows="${Math.min(10, 3 + Math.ceil(es.text.length / 110))}" aria-label="Executive summary">${esc(es.text)}</textarea>
            <div class="rp-narr-acts"><button type="button" class="pi-btn pi-btn-sm" data-savenarr ${st.busy ? 'disabled' : ''}>Save narrative (new revision)</button><span class="pi-small pi-muted">${esc(es.note)}</span></div></section>
          ${r.sections.map(section).join('')}
          ${(r.model ?? []).length && r.scope.includeSnapshots !== false ? `<section class="rp-sec"><h2>Model views</h2>${r.model.map(m => `<figure class="rp-snap">${m.fileId ? `<img src="${PI_API}/intel/reports/files/${m.fileId}?project=${encodeURIComponent(getActiveProject() ?? '')}&inline=1" alt="${esc(m.caption)}">` : `<p class="rp-empty">Not captured: ${esc(m.failure ?? 'unknown')}</p>`}
            <figcaption><b>${esc(m.caption)}</b> · ${esc(m.model ?? '')} ${m.version ? `V${esc(m.version)}` : ''} · ${m.elements?.length ?? 0} element(s) · ${esc(String(m.capturedAt ?? '').slice(0, 16).replace('T', ' '))} UTC${m.legend?.length ? ` · ${m.legend.map(l => `<i class="rp-sw" style="background:${esc(l.color ?? '#999')}"></i>${esc(l.label)}`).join(' ')}` : ''}</figcaption></figure>`).join('')}</section>` : ''}
          ${r.actionRegister?.length ? `<section class="rp-sec"><h2>Action register <small>proposed · not a task register</small></h2><p class="rp-note">Recommended and proposed actions from the records and engines; owners and dates only where documented. Nothing here assigns work.</p>${table({ columns: [{ key: 'ref', label: 'Ref' }, { key: 'record', label: 'Record' }, { key: 'problem', label: 'Problem' }, { key: 'action', label: 'Next action' }, { key: 'responsible', label: 'Responsible (documented)' }, { key: 'requiredDate', label: 'Required date' }, { key: 'state', label: 'Type' }], rows: r.actionRegister }, 'actions')}</section>` : ''}
          <section class="rp-sec"><h2>Limitations</h2><ul class="rp-items">${r.limitations.map(l => `<li>${esc(l)}</li>`).join('')}</ul></section>
          ${r.scope.includeEvidence !== false ? `<details class="rp-sec rp-ev"><summary><h2>Evidence appendix (${r.evidence.length})</h2></summary>${table({ columns: [{ key: 'ref', label: 'Ref' }, { key: 'type', label: 'Type' }, { key: 'source', label: 'Source' }, { key: 'location', label: 'Location' }, { key: 'record', label: 'Record' }], rows: r.evidence }, 'evidence')}</details>` : ''}
          <details class="rp-sec rp-prov"><summary><h2>Provenance</h2></summary><dl class="pi-dl">${[['Report', `${r.id} revision ${r.revision}${r.provenance.previousRevision ? ` (from ${r.provenance.previousRevision})` : ''}`], ['Reason', r.provenance.reason], ['Template', r.templateVersion], ['Mode', r.provenance.operatingMode], ['Generated by', `${r.generatedBy.role} perspective (${r.generatedBy.note})`],
            ['ACC data read', r.provenance.dataFreshness.accInventoryRetrievedAt ?? 'not linked'], ['Models', r.provenance.dataFreshness.models.join(', ') || '—'], ['Readiness snapshot', r.snapshot ? `${r.snapshot.id}${r.snapshot.duplicate ? ' (identical to an earlier capture)' : ''}` : 'none'], ['Document coverage', r.provenance.docCoverage ? `${r.provenance.docCoverage.withExtractedContent} of ${r.provenance.docCoverage.inAcc} ACC documents searchable` : '—'],
            ['Lookups', r.provenance.tools.join(', ')], ['Timing', `collect ${r.provenance.timings.collectMs} ms · assemble ${r.provenance.timings.assembleMs} ms`]].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></details>
        </article></div>`;
  }

  // ---------------------------------------------------------------- model view capture (real viewer, then restored)
  async function captureView(choice) {
    const proj = getActiveProject();
    let caption = 'Current model view', record = null, layers = null, elements = [], modelCodes = [], status = null;
    if (choice) {
      const [kind, rid] = choice.split(':');
      record = rid;
      const rec = snapRecords(st.r).find(x => x.id === rid);
      status = rec?.status ?? null;
      try {
        const byCode = kind === 'activity' ? Object.fromEntries(Object.entries((await piRequest(`/intel/model-mappings/${encodeURIComponent(rid)}/elements`)).models ?? {}).map(([c, m]) => [c, m.globalIds])) : (await piRequest(`/intel/highlight/${kind}/${encodeURIComponent(rid)}`)).models ?? {};
        elements = Object.values(byCode).flat(); modelCodes = Object.keys(byCode);
        if (!elements.length) return { failure: `${rid} has no confirmed model elements (mapping required): nothing to show`, caption: `${rid} · ${rec?.label ?? ''}`, record };
        const color = status === 'BLOCKED' ? '#d92d20' : '#f59e0b';
        layers = [{ key: 'selected', label: `${rid}${status ? ` (${status.replace(/_/g, ' ').toLowerCase()})` : ''}`, color, byCode }];
        caption = `${rid} · ${rec?.label ?? ''} (elements isolated)`;
      } catch (error) { return { failure: `the elements of ${rid} could not be read (${error.message})`, caption: rid, record }; }
    }
    if (!visual) return { failure: 'the model viewer is not available from this screen', caption, record };
    scrim.classList.add('rp-hidden');
    let shot = null, restoreText = '';
    try {
      const v0 = window.__piViewer;
      if (layers) {
        const r = await visual.run({ type: 'show_elements', project: proj, label: caption, layers, versions: {}, focus: 'fit', total: elements.length, sent: elements.length, isolate: true, fullViewer: true }); // the record's elements alone, in the Models screen's viewer: surrounding geometry would hide them
        if (!r.ok) return { failure: r.text, caption, record };
      } else if (!v0?.container?.isConnected || v0.container.offsetParent === null) {
        const r = await visual.run({ type: 'viewer', command: 'restore', project: proj });
        if (!window.__piViewer) return { failure: 'no model is open: open Models & Documents first', caption, record };
        void r;
      }
      // the shared viewer moves into the Models screen: wait until it has its full size, then for the highlight pulse (about 1.7 s) to settle
      // the docked Ask the Twin panel steps aside for the capture (the conversation is unchanged), so the view uses the full width
      document.body.classList.add('rp-capturing'); window.dispatchEvent(new Event('resize'));
      let w0 = -1; const t0 = Date.now();
      for (;;) { await new Promise(res => setTimeout(res, 200)); const w = window.__piViewer?.container?.clientWidth ?? 0; if ((w === w0 && w > 0) || Date.now() - t0 > 4000) break; w0 = w; }
      if (layers) { try { const vb = window.__piViewer; const bx = await vb.boxOf(layers[0].byCode); if (bx) await vb.flyToBox(bx, { fill: 0.6, padding: 1.5 }); } catch { /* the framing stays as the viewer set it */ } }
      await new Promise(res => setTimeout(res, 2200));
      const v = window.__piViewer;
      shot = (await v?.capture?.()) ?? null;
      const vis = v ? [...v.models()].filter(([, e]) => e.visible !== false).map(([c]) => c) : [];
      if (!modelCodes.length) modelCodes = vis;
      if (layers) { const r = await visual.run({ type: 'viewer', command: 'restore', project: proj }); restoreText = r.ok ? ' Your model view was restored.' : ''; visual.goBack?.(); }
      if (!shot) return { failure: 'the viewer could not produce an image', caption, record };
      return { image: shot.dataUrl, caption, record, status, elements, model: modelCodes.join(', '), legend: layers ? layers.map(l => ({ label: l.label, color: l.color })) : [], view: { isolated: Boolean(layers), models: vis }, restoreText };
    } finally { scrim.classList.remove('rp-hidden'); if (document.body.classList.contains('rp-capturing')) { document.body.classList.remove('rp-capturing'); window.dispatchEvent(new Event('resize')); } }
  }

  // ---------------------------------------------------------------- events
  box.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b || st.busy) return;
    const r = st.r, order = [...r.scope.sections];
    if (b.matches('[data-close]')) return close();
    if (b.dataset.more) { st.show[b.dataset.more] = (st.show[b.dataset.more] ?? ROWS) + ROWS; return render(); }
    if (b.dataset.up || b.dataset.down) { const i = Number(b.dataset.up ?? b.dataset.down), j = b.dataset.up ? i - 1 : i + 1; [order[i], order[j]] = [order[j], order[i]]; return revise({ order }, 'Reordering'); }
    if (b.dataset.rm) return revise({ removeSections: [b.dataset.rm] }, `Removing ${SECTION_NAMES[b.dataset.rm] ?? b.dataset.rm}`);
    if (b.matches('[data-rescope]')) {
      const disciplines = [...box.querySelectorAll('[data-disc]:checked')].map(x => x.dataset.disc);
      const period = box.querySelector('[data-period]').value || null, storey = box.querySelector('[data-storey]').value.trim() || null;
      return revise({ disciplines, period, storey }, 'Collecting the data again');
    }
    if (b.matches('[data-savenarr]')) { const text = box.querySelector('[data-narr]').value.trim(); if (text && text !== r.executiveSummary.text) return revise({ narrative: { executiveSummary: text } }, 'Saving the narrative'); return render('The narrative is unchanged.'); }
    if (b.dataset.export) {
      st.busy = true; render(`Exporting ${b.dataset.export.toUpperCase()}…`);
      try { await piRequest(`/intel/reports/${encodeURIComponent(id)}/export`, { method: 'POST', body: { formats: [b.dataset.export], revision: r.revision } }); await load(r.revision); render(`${b.dataset.export.toUpperCase()} ready: use the download button.`); }
      catch (error) { render(`Export failed: ${error.message}`); } finally { st.busy = false; render(); }
      return undefined;
    }
    if (b.matches('[data-draft]')) {
      const dtype = box.querySelector('[data-dtype]').value;
      st.busy = true; render('Preparing the draft (the report files are attached)…');
      try { const { draft } = await piRequest('/intel/comms', { method: 'POST', body: { type: dtype, reportId: id, revision: r.revision } }); await load(r.revision); st.busy = false; render(''); await openCommDraft(drawer, draft.id, { draft }); }
      catch (error) { st.busy = false; render(`Draft failed: ${error.message}`); }
      return undefined;
    }
    if (b.matches('[data-snap]')) {
      const choice = box.querySelector('[data-snaprec]').value; // read before the re-render resets the form
      st.busy = true; render('Capturing the model view…');
      const shot = await captureView(choice);
      try {
        st.r = (await piRequest(`/intel/reports/${encodeURIComponent(id)}/model-snapshot`, { method: 'POST', body: shot.image ? shot : { caption: shot.caption, record: shot.record, failure: shot.failure } })).report;
        onRevision?.(st.r);
        st.busy = false; render(shot.image ? `Model view added (revision ${st.r.revision}).${shot.restoreText ?? ''}` : `Model view not captured: ${shot.failure}. The report says so (revision ${st.r.revision}).`);
      } catch (error) { st.busy = false; render(`Model view not added: ${error.message}`); }
      return undefined;
    }
    return undefined;
  });
  box.addEventListener('change', async e => {
    if (st.busy) return;
    const t = e.target;
    if (t.matches('[data-rev]')) { await load(Number(t.value)); return render(`Showing revision ${t.value}.`); }
    if (t.matches('[data-add]') && t.value) return revise({ addSections: [t.value] }, `Adding ${SECTION_NAMES[t.value]}`);
    if (t.matches('[data-opt]')) return revise({ [t.dataset.opt]: t.checked }, 'Updating the content');
    if (t.matches('[data-len]')) return revise({ summaryLength: t.value }, 'Rewriting the summary');
    if (t.matches('[data-aud]')) return revise({ audience: t.value }, 'Changing the audience');
    if (t.matches('[data-title]') && t.value.trim() && t.value.trim() !== st.r.title) return revise({ title: t.value.trim() }, 'Renaming');
    return undefined;
  });
  scrim.addEventListener('click', e => { if (e.target === scrim) close(); });

  try { await load(revision); render(''); } catch (error) { box.innerHTML = `<div class="pi-state error"><h3>Could not open the report</h3><p>${esc(error.message)}</p><button type="button" class="pi-btn pi-btn-sm" data-close>Close</button></div>`; box.querySelector('[data-close]').onclick = close; }
  return { close };
}

/** Records of the report that can have model elements (activities with a mapping, coordination and model findings). */
function snapRecords(r) {
  const out = new Map();
  for (const s of r.sections) for (const row of s.table?.rows ?? []) {
    const id = String(row.id ?? '');
    if (/^ACT-/.test(id)) out.set(id, { kind: 'activity', id, label: row.name ?? '', status: row._status ?? null });
    else if (/^CL-/.test(id)) out.set(id, { kind: 'issue', id, label: row.title ?? '', status: 'AT_RISK' });
    else if (/^AF-/.test(id)) out.set(id, { kind: 'auditFinding', id, label: row.description ?? row.title ?? '', status: null });
  }
  return [...out.values()].slice(0, 40);
}

/** The "Generate report" popover of a workspace: template (this hub's, the role's first), horizon, disciplines, formats. */
export async function openGenerateDialog({ anchor, hubId, role, visual = null, onDone = null }) {
  document.querySelector('.rp-gen')?.remove();
  const { templates } = await piRequest(`/intel/reports/templates?role=${encodeURIComponent(role)}`);
  const forHub = HUB_TEMPLATES[hubId] ?? [];
  const list = [...templates.filter(t => forHub.includes(t.id) && t.roles.includes(role)), ...templates.filter(t => forHub.includes(t.id) && !t.roles.includes(role))];
  const pop = document.createElement('div');
  pop.className = 'rp-gen';
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Generate report');
  pop.innerHTML = `<h3>${icon('assignment', 16)} Generate report</h3>
    <label class="pi-field">Template<select data-tpl>${list.map(t => `<option value="${t.id}">${esc(t.title)}</option>`).join('')}</select></label>
    <label class="pi-field">Horizon<select data-period><option value="">project setting</option><option value="7d">next week</option><option value="2w">two weeks</option><option value="4w">four weeks</option><option value="6w">six weeks</option></select></label>
    <fieldset class="rp-disc"><legend>Disciplines (none = all)</legend>${DISCIPLINES.map(d => `<label><input type="checkbox" data-disc="${d}">${d}</label>`).join('')}</fieldset>
    <fieldset class="rp-disc"><legend>Export now</legend>${['pdf', 'xlsx', 'docx'].map(f => `<label><input type="checkbox" data-fmt="${f}">${f === 'xlsx' ? 'Excel' : f === 'docx' ? 'Word' : 'PDF'}</label>`).join('')}</fieldset>
    <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-go>Generate</button><button type="button" class="pi-btn pi-btn-sm" data-x>Cancel</button></div><p class="pi-small" data-m></p>`;
  document.body.append(pop);
  const rect = anchor.getBoundingClientRect();
  pop.style.top = `${rect.bottom + 6}px`; pop.style.left = `${Math.max(8, rect.right - 340)}px`;
  const shut = () => { pop.remove(); document.removeEventListener('mousedown', outside); };
  const outside = e => { if (!pop.contains(e.target) && e.target !== anchor) shut(); };
  setTimeout(() => document.addEventListener('mousedown', outside), 0);
  pop.querySelector('[data-x]').onclick = shut;
  pop.querySelector('[data-go]').onclick = async () => {
    const go = pop.querySelector('[data-go]'); go.disabled = true; pop.querySelector('[data-m]').textContent = 'Collecting the data…';
    const formats = [...pop.querySelectorAll('[data-fmt]:checked')].map(x => x.dataset.fmt);
    try {
      const { report } = await piRequest('/intel/reports', { method: 'POST', body: { template: pop.querySelector('[data-tpl]').value, period: pop.querySelector('[data-period]').value || undefined, disciplines: [...pop.querySelectorAll('[data-disc]:checked')].map(x => x.dataset.disc), formats, export: formats.length > 0, context: { role } } });
      shut(); onDone?.(report);
      await openReportPreview(report.id, { visual });
    } catch (error) { pop.querySelector('[data-m]').textContent = error.message; go.disabled = false; }
  };
}

/** Which templates a workspace offers (its own subject; the role's templates first). */
export const HUB_TEMPLATES = {
  readiness: ['weekly-readiness', 'critical-blockers', 'management-summary', 'readiness-comparison'],
  delivery: ['information-delivery', 'information-exchange', 'information-governance', 'document-review', 'overdue-documents'],
  'bim-quality': ['bim-quality', 'model-acceptance', 'requirement-compliance', 'model-corrections', 'element-validation'],
  coordination: ['bim-coordination', 'coordination-agenda', 'finding-detail'],
  'document-management': ['document-review', 'overdue-documents', 'document-versions'],
  engineering: ['engineering-gaps', 'equipment-completeness', 'schedule-vs-model', 'technical-clarification'],
  modelling: ['modelling-tasks', 'model-corrections', 'element-validation'],
};

/** The report library (history): newest first, open any revision. */
export async function openReportHistory(drawer, { visual = null } = {}) {
  const { reports } = await piRequest('/intel/reports');
  const el = drawer.open({ title: 'Reports', subtitle: 'Generated in this project · each revision is kept unchanged', width: 560, body: reports.length
    ? `<ul class="rp-hist">${reports.map(x => `<li><button type="button" data-open="${esc(x.id)}"><b>${esc(x.title)}</b><small>${esc(x.id)} · revision ${x.revision} · ${esc(String(x.generatedAt).slice(0, 16).replace('T', ' '))} UTC${x.assessmentDate ? ` · assessment ${esc(x.assessmentDate)}` : ''}${x.formats.length ? ` · ${esc(x.formats.join(', ').toUpperCase())}` : ''}</small></button></li>`).join('')}</ul>`
    : '<p class="pi-muted">No report has been generated in this project yet. Ask "prepare my weekly report", or use Generate report in a workspace.</p>' });
  el.addEventListener('click', e => { const b = e.target.closest('[data-open]'); if (b) { drawer.close(); void openReportPreview(b.dataset.open, { visual }); } });
}
