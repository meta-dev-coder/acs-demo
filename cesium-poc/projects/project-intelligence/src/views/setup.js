/**
 * Administration › Project setup (Phase 2.4): onboarding a project by configuration, not development.
 *
 *   1 Project      name, type, description, time zone, assessment date and look-ahead
 *   2 ACC          hub, project and folders of THIS project's own ACC connection (no global selection)
 *   3 Files        discovered files with a suggested category, manual override, processing limitation
 *   4 Models       any IFC files: display name, discipline (custom allowed), code, reference model
 *   5 Process      conversion with progress, failure and retry; federation / alignment checks (reported, never corrected)
 *   6 Schedules    column mapping for CSV / Excel registers (suggested, manual, fixed values, date format, saved templates)
 *   7 Knowledge    the existing governance reader on this project's documents; unsupported structures named
 *   8 Summary      what was onboarded, what works, what is not supported; open the project
 * Everyone can read it; changes need configuration rights (decided by the server).
 */
import { piRequest } from '../ui/api.js';
import { esc, fmtTime, icon } from '../ui/dom.js';
import { PERIODS } from '../model/assessment.js';
import { REGISTERS } from '../model/schema.js';
import { emptyState, errorState, loadingState, panel, pill, subtabs } from '../ui/components.js';
import './views.css';

const STEPS = [['details', '1 Project', 'home'], ['acc', '2 ACC', 'cloud'], ['files', '3 Files', 'folder'], ['models', '4 Models', 'layers'], ['process', '5 Process', 'sync'],
  ['schedules', '6 Schedules', 'assignment'], ['knowledge', '7 Knowledge', 'graph'], ['summary', '8 Summary', 'check']];
const DISCIPLINES = ['Architecture', 'Structural', 'Mechanical', 'HVAC', 'Electrical', 'Plumbing', 'Fire Protection', 'MEP / Building Services', 'Civil', 'Landscape'];
const STATE_PILL = { ready: ['ok', 'Processed'], running: ['warn', 'Processing'], failed: ['bad', 'Failed'], not_converted: ['unk', 'Not processed'], missing: ['bad', 'Missing in ACC'], no_version: ['bad', 'No version'] };
const CAP_PILL = { available: ['ok', 'Available'], needs: ['warn', 'Needs information'], not_supported: ['unk', 'Not supported yet'] };

export function mountSetup({ host, app }) {
  const params = new URLSearchParams(location.search);
  const isNew = params.get('new') === '1' || !app.project;
  const st = { step: isNew ? 'details' : STEPS.some(s => s[0] === params.get('step')) ? params.get('step') : 'summary', isNew, disposed: false, poll: null, sched: { register: 'schedule' } };
  host.innerHTML = `<section class="pi-page setup">
    <header class="pi-pagehead"><div><h1>${isNew ? 'New project' : 'Project setup'}</h1><div class="pi-pagehead-meta">Administration · ${esc(isNew ? 'onboard a project by configuration' : app.project?.name ?? '')}</div></div></header>
    ${isNew ? '' : subtabs(STEPS, st.step)}<div class="setup-body"></div></section>`;
  const body = host.querySelector('.setup-body');
  const setUrl = () => { const p = new URLSearchParams(location.search); p.set('step', st.step); p.delete('new'); history.replaceState(null, '', `?${p}`); };
  const fail = error => `<p class="pi-alert pi-tone-bad">${esc(error.message)}${error.hint ? ` <span class="pi-muted">${esc(error.hint)}</span>` : ''}</p>`;
  const run = async (fn, btn) => {
    if (btn) btn.disabled = true;
    const msg = body.querySelector('[data-msg]');
    try { await fn(); } catch (error) { if (msg) msg.innerHTML = fail(error); else body.insertAdjacentHTML('afterbegin', fail(error)); return false; } finally { if (btn) btn.disabled = false; }
    return true;
  };
  const next = step => { st.step = step; void render(); };
  const nextBtn = (step, label = 'Next') => `<button type="button" class="pi-btn pi-btn-primary" data-next="${step}">${esc(label)} ${icon('arrow', 16)}</button>`;

  // ---------------------------------------------------------------- 1 project
  async function details() {
    const p = isNew ? { name: '', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', assessment: { mode: 'live', period: '6w' } } : app.project;
    const a = p.assessment ?? { mode: 'live', period: '6w' };
    body.innerHTML = panel({ title: isNew ? 'Project details' : 'Project details', iconName: 'home', body: `<form class="setup-form" data-form="details">
      <label class="pi-field">Project name<input name="name" required maxlength="120" value="${esc(p.name ?? '')}" placeholder="e.g. Harbourview Clinic"></label>
      <label class="pi-field">Project type <span class="pi-muted">(optional)</span><input name="type" maxlength="60" value="${esc(p.type ?? '')}" placeholder="e.g. Healthcare, Office, Infrastructure"></label>
      <label class="pi-field">Description <span class="pi-muted">(optional)</span><textarea name="description" rows="2" maxlength="500">${esc(p.description ?? '')}</textarea></label>
      <label class="pi-field">Time zone<input name="timezone" value="${esc(p.timezone ?? 'UTC')}" placeholder="Europe/London"></label>
      <fieldset class="setup-row"><legend>Assessment date</legend>
        <label><input type="radio" name="mode" value="live" ${a.mode !== 'scenario' ? 'checked' : ''}> Today (live)</label>
        <label><input type="radio" name="mode" value="scenario" ${a.mode === 'scenario' ? 'checked' : ''}> Fixed date <input type="date" name="asOf" value="${esc(a.asOf ?? '')}"></label></fieldset>
      <label class="pi-field">Default look-ahead<select name="period">${PERIODS.filter(x => x.id !== 'custom').map(x => `<option value="${x.id}" ${x.id === (a.period ?? '6w') ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
      <p class="pi-small pi-muted">No dataset-specific fields: models, documents and schedules are chosen in the next steps.</p>
      <div class="pi-actions"><button class="pi-btn pi-btn-primary">${isNew ? 'Create project and continue' : 'Save'}</button><span data-msg></span></div></form>` });
  }
  async function saveDetails(f) {
    const v = n => f.elements[n].value.trim();
    const assessment = v('mode') === 'scenario' || f.querySelector('[name="mode"]:checked')?.value === 'scenario' ? { mode: 'scenario', asOf: v('asOf'), period: v('period') } : { mode: 'live', period: v('period') };
    const payload = { name: v('name'), type: v('type'), description: v('description'), timezone: v('timezone'), assessment };
    if (isNew) {
      const r = await piRequest('/intel/projects', { method: 'POST', body: payload });
      const p = new URLSearchParams(location.search); p.set('section', 'setup'); p.set('step', 'acc'); p.delete('new'); history.replaceState(null, '', `?${p}`);
      app.switchProject(r.project.id);
      return;
    }
    await piRequest(`/intel/projects/${encodeURIComponent(app.project.id)}`, { method: 'PUT', body: payload });
    await app.refreshProjects?.();
    body.querySelector('[data-msg]').innerHTML = '<span class="pi-text-ok">Saved.</span>';
  }

  // ---------------------------------------------------------------- 2 ACC
  async function acc() {
    const s = await piRequest('/status');
    const m = s.mapping;
    st.acc ??= { hubId: m?.hubId ?? null, projectId: m?.projectId ?? null, folders: new Map((m?.folders ?? []).map(f => [f.id, f])), tree: null };
    const conn = s.acc.state === 'connected' ? pill('ok', `Autodesk: ${s.acc.authMode === 'app' ? 'app access' : 'signed in'}`) : s.acc.state === 'mock_only' ? pill('warn', 'Autodesk: not signed in (MOCK ACC only)') : pill('bad', `Autodesk: ${s.acc.state.replace(/_/g, ' ')}`);
    body.innerHTML = `${panel({ title: 'This project\'s ACC connection', iconName: 'cloud', body: `<p>${conn}${s.acc.mockEnabled ? ` ${pill('warn', 'MOCK ACC test integration enabled')}` : ''}</p>
      ${m ? `<dl class="pi-dl"><dt>ACC project</dt><dd><b>${esc(m.projectName)}</b>${m.mock ? ` ${pill('warn', 'MOCK')}` : ''}</dd><dt>Hub</dt><dd>${esc(m.hubName ?? '')}</dd>
        <dt>Folders</dt><dd>${m.folders?.length ? m.folders.map(f => esc((f.path?.length ? f.path : [f.name]).join(' / '))).join('<br>') : 'Project Files (all)'}</dd>
        <dt>Last sync</dt><dd>${s.sync?.lastSuccessfulAt ? `${esc(fmtTime(s.sync.lastSuccessfulAt))} · ${s.sync.files} files` : '—'}${s.sync?.ok === false ? ` <span class="pi-text-bad">${esc(s.sync.error?.message ?? '')}</span>` : ''}</dd></dl>` : '<p class="pi-muted">Not connected. Each project has its own connection: choosing one here does not change any other project.</p>'}
      <div class="pi-actions"><button type="button" class="pi-btn" data-act="discover">${icon('search', 15)} ${m ? 'Change ACC project or folders' : 'Choose an ACC project'}</button>${m ? `<button type="button" class="pi-btn" data-act="sync">${icon('sync', 15)} Sync now</button>${nextBtn('files')}` : ''}<span data-msg></span></div>` })}
      <div data-kg="picker"></div>`;
  }
  async function picker() {
    const el = body.querySelector('[data-kg="picker"]');
    el.innerHTML = loadingState('Asking Autodesk which hubs and projects these credentials can see…');
    const d = await piRequest('/acc/projects').catch(error => ({ error }));
    if (d.error) { el.innerHTML = fail(d.error); return; }
    el.innerHTML = panel({ title: 'Authorised hubs and projects', iconName: 'cloud', bodyCls: 'flush', body: `<table class="pi-table"><thead><tr><th></th><th>ACC project</th><th>Hub</th><th>Already used by</th></tr></thead><tbody>
      ${d.hubs.flatMap(h => (h.accessible ? h.projects.map(p => `<tr><td><input type="radio" name="accp" data-hub="${esc(h.id)}" data-proj="${esc(p.id)}" ${p.id === st.acc.projectId ? 'checked' : ''}></td><td>${esc(p.name)}${h.mock ? ` ${pill('warn', 'MOCK')}` : ''}</td><td>${esc(h.name)}</td><td class="pi-small">${esc((p.usedBy ?? []).join(', ') || '—')}</td></tr>`)
        : [`<tr><td></td><td colspan="3" class="pi-text-bad">${esc(h.name)}: ${esc(h.error?.message ?? 'not accessible')}</td></tr>`])).join('')}</tbody></table>
      <div data-kg="folders" class="setup-folders"></div>` });
    if (st.acc.projectId) await folders();
  }
  async function folders(parentId = null, into = null) {
    const el = into ?? body.querySelector('[data-kg="folders"]');
    el.innerHTML = loadingState('Reading folders…');
    const q = `hubId=${encodeURIComponent(st.acc.hubId)}&projectId=${encodeURIComponent(st.acc.projectId)}${parentId ? `&folder=${encodeURIComponent(parentId)}` : ''}`;
    const d = await piRequest(`/acc/folders?${q}`).catch(error => ({ error }));
    if (d.error) { el.innerHTML = fail(d.error); return; }
    const parentPath = into?.dataset.path ? JSON.parse(into.dataset.path) : [];
    el.innerHTML = `${parentId ? '' : '<p class="pi-small"><b>Folders to read</b> (none selected = all of "Project Files"):</p>'}<ul class="setup-tree">${d.folders.map(f => { const path = [...parentPath, f.name];
      return `<li><label><input type="checkbox" data-folder="${esc(f.id)}" data-name="${esc(f.name)}" data-fpath='${esc(JSON.stringify(path))}' ${st.acc.folders.has(f.id) ? 'checked' : ''}> ${icon('folder', 14)} ${esc(f.name)}</label>
        <button type="button" class="pi-link pi-small" data-open="${esc(f.id)}">open</button><div class="setup-sub" data-path='${esc(JSON.stringify(path))}'></div></li>`; }).join('')}</ul>
      ${d.items?.length ? `<p class="pi-small pi-muted">${d.items.length} file(s) here: ${esc(d.items.slice(0, 6).map(i => i.name).join(', '))}${d.items.length > 6 ? '…' : ''}</p>` : ''}
      ${parentId ? '' : '<div class="pi-actions"><button type="button" class="pi-btn pi-btn-primary" data-act="connect">Connect and read files</button></div>'}`;
  }

  // ---------------------------------------------------------------- 3 files
  async function files() {
    const d = await piRequest('/acc/files').catch(error => ({ error }));
    if (d.error || !d.files) { body.innerHTML = d.error ? fail(d.error) : emptyState({ icon: 'folder', title: 'No files read yet', text: 'Connect ACC and sync first.' }); return; }
    st.files = d;
    const by = d.files.reduce((a, f) => ({ ...a, [f.category]: (a[f.category] ?? 0) + 1 }), {});
    body.innerHTML = `<div class="kg-stats">${Object.entries(d.categories).filter(([k]) => by[k]).map(([k, label]) => `<div class="rc-stat"><div><b>${by[k]}</b><span>${esc(label)}</span></div></div>`).join('')}</div>
      ${panel({ title: `Discovered files (${d.files.length})`, iconName: 'folder', bodyCls: 'flush pi-panel-scroll', cls: 'setup-files',
        actions: '<button type="button" class="pi-btn pi-btn-sm" data-act="save-files">Save classification</button>',
        body: `<table class="pi-table"><thead><tr><th>File</th><th>Folder</th><th>Category</th><th>Suggested because</th><th>Limitation</th></tr></thead><tbody>
        ${d.files.map(f => `<tr><td>${esc(f.name)}</td><td class="pi-small pi-muted">${esc((f.folderPath ?? []).slice(1).join(' / '))}</td>
          <td><select data-cat="${esc(f.itemId)}" data-was="${esc(f.category)}">${Object.entries(d.categories).map(([k, l]) => `<option value="${k}" ${k === f.category ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${f.overridden ? ' <span class="pi-tag">set by a person</span>' : ''}</td>
          <td class="pi-small pi-muted">${esc(f.suggestedBasis)}</td><td class="pi-small ${f.limitation ? 'pi-text-warn' : 'pi-muted'}">${esc(f.limitation ?? '—')}</td></tr>`).join('')}</tbody></table>` })}
      <div class="pi-actions"><span data-msg></span>${nextBtn('models')}</div>`;
  }

  // ---------------------------------------------------------------- 4 models
  async function models() {
    const d = await piRequest('/models');
    st.models = d;
    const conf = new Map(d.models.map(m => [m.item?.itemId, m]));
    if (!d.candidates.length) { body.innerHTML = emptyState({ icon: 'layers', title: 'No IFC files discovered', text: 'Sync ACC first. Native authoring files (.rvt, .dwg …) are not read: export IFC.' }); return; }
    body.innerHTML = panel({ title: `IFC files in this project (${d.candidates.length})`, iconName: 'layers', bodyCls: 'flush', body: `<table class="pi-table setup-models"><thead><tr><th>Use</th><th>Source file</th><th>Version</th><th>Display name</th><th>Discipline</th><th>Code</th><th>Reference</th></tr></thead><tbody>
      ${d.candidates.map(c => { const m = conf.get(c.itemId); const s = c.suggestion; return `<tr data-model="${esc(c.itemId)}">
        <td><input type="checkbox" data-f="use" ${m || !d.models.length ? 'checked' : ''}></td><td><div class="pi-cell-2"><span>${esc(c.name)}</span><small class="pi-muted">${esc((c.folderPath ?? []).slice(1).join(' / '))} · ${esc(s.basis)}</small></div></td>
        <td>V${esc(c.latestVersion?.versionNumber ?? '?')}</td><td><input data-f="name" value="${esc(m?.name ?? s.name)}"></td>
        <td><input data-f="discipline" list="setup-disc" value="${esc(m?.discipline ?? s.discipline)}"></td><td><input data-f="code" class="setup-code" value="${esc(m?.code ?? s.code)}"></td>
        <td><input type="radio" name="ref" data-f="reference" ${(m ? m.reference : !d.models.length && /architect/i.test(s.discipline)) ? 'checked' : ''}></td></tr>`; }).join('')}</tbody></table>
      <datalist id="setup-disc">${DISCIPLINES.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <p class="pi-small pi-muted kg-empty">Any number of models, any codes, several per discipline, custom disciplines. The reference model's storeys name the levels; nothing else depends on it.</p>
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-primary" data-act="save-models">Save models</button><span data-msg></span></div>` });
  }

  // ---------------------------------------------------------------- 5 process
  async function processStep() {
    const [d, fed] = await Promise.all([piRequest('/models'), piRequest('/federation').catch(() => null)]);
    if (!d.models.length) { body.innerHTML = emptyState({ icon: 'layers', title: 'No models configured', text: 'Choose the models in step 4.' }); return; }
    const running = d.models.some(m => m.conversion.state === 'running');
    body.innerHTML = `${panel({ title: 'Model processing', iconName: 'sync', bodyCls: 'flush', actions: '<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-act="convert-all">Process all not yet processed</button>',
      body: `<table class="pi-table"><thead><tr><th>Model</th><th>Discipline</th><th>Source</th><th>Status</th><th>Elements</th><th>Coordinates</th><th></th></tr></thead><tbody>
      ${d.models.map(m => { const c = m.conversion; const [tone, label] = STATE_PILL[c.state] ?? ['unk', c.state];
        return `<tr><td><b>${esc(m.code)}</b> ${esc(m.name)}${m.reference ? ' <span class="pi-tag">reference</span>' : ''}</td><td>${esc(m.discipline)}</td><td class="pi-small">${esc(m.fileName)} · V${esc(m.item?.latestVersion?.versionNumber ?? '?')}</td>
        <td>${pill(tone, label)}${c.phase ? ` <small class="pi-muted">${esc(c.phase)}</small>` : ''}${c.error ? `<br><small class="pi-text-bad">${esc(c.error.message ?? '')}</small>` : ''}</td>
        <td class="pi-small">${c.diagnostics ? `${c.diagnostics.withGeometry?.toLocaleString()} / ${c.diagnostics.elements?.toLocaleString()} with geometry · ${esc(c.diagnostics.schema ?? '')}` : '—'}</td>
        <td class="pi-small">${c.diagnostics?.georeference ? (c.diagnostics.georeference.mapConversion ? `IfcMapConversion${c.diagnostics.georeference.crs ? ` (${esc(c.diagnostics.georeference.crs)})` : ''}` : 'local only') : '—'}</td>
        <td>${c.state === 'not_converted' ? `<button type="button" class="pi-btn pi-btn-sm" data-convert="${esc(m.code)}">Process</button>` : c.state === 'failed' ? `<button type="button" class="pi-btn pi-btn-sm" data-convert="${esc(m.code)}" data-force="1">Retry</button>` : c.state === 'ready' ? `<button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-convert="${esc(m.code)}" data-force="1">Reprocess</button>` : ''}</td></tr>`; }).join('')}</tbody></table>` })}
      ${fed?.checks?.length ? panel({ title: `Alignment assessment (reference ${fed.reference ?? '—'})`, iconName: 'layers', bodyCls: 'flush', body: `<table class="pi-table"><thead><tr><th>Check</th><th>Result</th><th>Detail</th></tr></thead><tbody>
        ${fed.checks.map(c => `<tr><td>${esc(c.label)}</td><td>${pill(c.status === 'pass' ? 'ok' : c.status === 'fail' ? 'bad' : 'info', c.status)}</td><td class="pi-small">${esc(c.detail)}</td></tr>`).join('')}</tbody></table>
        <p class="pi-small pi-muted kg-empty">Misalignment is reported, never corrected automatically: models are shown in their own coordinates.</p>` }) : ''}
      <div class="pi-actions"><span data-msg></span><button type="button" class="pi-btn" data-go="models">${icon('layers', 15)} Open the federated viewer</button>${nextBtn('schedules')}</div>`;
    clearTimeout(st.poll);
    if (running && !st.disposed) st.poll = setTimeout(() => { if (st.step === 'process' && !st.disposed) void render(); }, 2500);
  }

  // ---------------------------------------------------------------- 6 schedules
  async function schedules() {
    const f = await piRequest('/acc/files').catch(() => ({ files: [] }));
    const docs = (f.files ?? []).filter(x => ['csv', 'xlsx'].includes(x.extension));
    const s = st.sched;
    body.innerHTML = `${panel({ title: 'Import a schedule or register with a column mapping', iconName: 'assignment', body: `<div class="setup-row">
      <label class="pi-field">Register<select data-s="register">${REGISTERS.map(r => `<option value="${r.id}" ${r.id === s.register ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label>
      <label class="pi-field">File from this project's ACC<select data-s="item"><option value="">—</option>${docs.map(x => `<option value="${esc(x.itemId)}" ${x.itemId === s.itemId ? 'selected' : ''}>${esc(x.name)} · ${esc(x.categoryLabel)}</option>`).join('')}</select></label>
      <label class="pi-field">or upload<input type="file" data-s="file" accept=".csv,.xlsx"></label>
      <button type="button" class="pi-btn" data-act="read-columns">Read columns</button></div>
      <p class="pi-small pi-muted">CSV and Excel exports (for example from Primavera P6 or MS Project) with any column names. Native XER / MPP files are not read: export them as CSV or Excel. Activity ids such as A1010 are kept as they are.</p><span data-msg></span>` })}
      <div data-kg="mapping">${s.suggest ? mappingPanel() : ''}</div><div data-kg="result">${s.result ?? ''}</div>`;
  }
  function mappingPanel() {
    const s = st.sched, d = s.suggest, cur = s.mapping.columns;
    const sampleOf = h => [...new Set(d.sample.map(r => r[h]).filter(Boolean))].slice(0, 3).join(' · ');
    return panel({ title: `Column mapping · ${d.rows} rows · ${d.headers.length} source columns`, iconName: 'link', bodyCls: 'flush', body: `${d.profile ? `<p class="pi-alert pi-tone-info kg-empty">Saved template "${esc(d.profile.name)}" matches these columns and was applied.</p>` : ''}
      <table class="pi-table setup-map"><thead><tr><th>Field</th><th>Source column</th><th>Fixed value</th><th>Sample</th></tr></thead><tbody>
      ${d.targets.map(t => { const c = cur[t.key] ?? {}; return `<tr><td>${esc(t.header)}${t.required ? ' <b class="pi-text-bad">*</b>' : ''}<br><small class="pi-muted">${esc(t.type)}${t.values ? `: ${esc(t.values.join(', '))}` : ''}</small></td>
        <td><select data-map="${esc(t.key)}"><option value="">— not mapped —</option>${d.headers.map(h => `<option ${c.source === h ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></td>
        <td><input data-fixed="${esc(t.key)}" value="${esc(c.value ?? '')}" placeholder="${t.required ? 'or a value for every row' : ''}"></td><td class="pi-small pi-muted">${esc(c.source ? sampleOf(c.source) : '')}</td></tr>`; }).join('')}</tbody></table>
      <div class="setup-row kg-empty"><label class="pi-field">Date format<select data-s="dateFormat">${d.dateFormats.map(x => `<option ${x === s.mapping.dateFormat ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <label class="pi-field">Save as template<input data-s="profile" placeholder="e.g. P6 CSV export" value="${esc(d.profile?.name ?? '')}"></label></div>
      <p class="pi-small pi-muted kg-empty">Unmapped columns are not discarded: every original value is kept with the record as its source values.</p>
      <div class="pi-actions kg-empty"><button type="button" class="pi-btn" data-act="preview">Preview</button><button type="button" class="pi-btn pi-btn-primary" data-act="import">Import</button><button type="button" class="pi-btn pi-btn-text" data-act="save-profile">Save template</button></div>` });
  }
  const readMapping = () => {
    const columns = {};
    for (const sel of body.querySelectorAll('[data-map]')) { const k = sel.dataset.map; const fixed = body.querySelector(`[data-fixed="${k}"]`)?.value.trim(); if (sel.value) columns[k] = { source: sel.value }; else if (fixed) columns[k] = { value: fixed }; }
    return { columns, dateFormat: body.querySelector('[data-s="dateFormat"]')?.value ?? 'auto' };
  };
  const sourceBody = async () => {
    const s = st.sched;
    if (s.upload) return { fileName: s.upload.name, contentBase64: s.upload.data };
    if (!s.itemId) throw new Error('Choose a file from ACC or upload one.');
    return { accItemId: s.itemId };
  };
  const resultHtml = (p, committed) => panel({ title: committed ? 'Imported' : 'Preview', iconName: committed ? 'check' : 'search', body: `<p>${pill(p.rejected ? 'warn' : 'ok', `${p.valid} valid`)} ${p.rejected ? pill('bad', `${p.rejected} rejected`) : ''} · created ${p.changes.created}, updated ${p.changes.updated}, unchanged ${p.changes.unchanged}${committed ? ` · <b>import ${committed.importId}</b>` : ''}</p>
    ${p.fileErrors.length ? `<ul class="pi-text-bad">${p.fileErrors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
    ${p.errors.length ? `<table class="pi-table"><thead><tr><th>Row</th><th>Column</th><th>Problem</th></tr></thead><tbody>${p.errors.slice(0, 30).map(e => `<tr><td>${e.row}</td><td>${esc(e.column)}</td><td>${esc(e.message)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${p.warnings.map(w => `<p class="pi-small pi-text-warn">${esc(w)}</p>`).join('')}
    ${p.rowsPreview.length ? `<p class="pi-small pi-muted">${p.rowsPreview.slice(0, 12).map(r => `${esc(r.id)} (${r.change})`).join(' · ')}${p.rowsPreview.length > 12 ? ' …' : ''}</p>` : ''}` });

  // ---------------------------------------------------------------- 7 knowledge
  async function knowledge() {
    const d = await piRequest('/intel/knowledge/documents');
    body.innerHTML = `${panel({ title: 'Organisation and responsibilities from this project\'s documents', iconName: 'graph', bodyCls: 'flush', actions: '<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-act="ksync">Read governance documents</button>',
      body: d.documents.length ? `<table class="pi-table"><thead><tr><th>Document</th><th>Read as</th><th>Tables recognised</th><th class="num">Relationships</th></tr></thead><tbody>
        ${d.documents.filter(x => x.source !== 'user').map(x => `<tr><td>${esc(x.file_name)}</td><td class="pi-small">${esc(x.classification ?? '')}</td><td class="pi-small">${esc((x.stats?.interpreters ?? []).join(', ') || '—')}${x.stats?.unsupported?.length ? `<br><span class="pi-text-warn">${esc(x.stats.unsupported.join('; '))}</span>` : ''}</td><td class="num">${x.stats?.relationships ?? 0}</td></tr>`).join('')}</tbody></table>`
        : `<p class="pi-muted kg-empty">Nothing read yet. ${d.pending.length} document(s) classified as governance, specification or delivery plan are waiting.</p>` })}
      <p class="pi-small pi-muted">Recognised tables: contact directories, RACI matrices, interface matrices, escalation / communication matrices, organisation charts, RFI registers, requirement lists, delivery plans. RASCI matrices and information-exchange tables are named as not supported yet. Extracted relationships stay subject to the Validation Queue; nothing is invented.</p>
      <div class="pi-actions"><span data-msg></span><button type="button" class="pi-btn" data-go="knowledge">${icon('graph', 15)} Open Project Knowledge</button>${nextBtn('summary')}</div>`;
  }

  // ---------------------------------------------------------------- 8 summary
  async function summary() {
    const s = await piRequest('/onboarding/summary');
    const tile = (label, v, sub = '') => `<div class="rc-stat"><div><b>${esc(v)}</b><span>${esc(label)}</span><small>${esc(sub)}</small></div></div>`;
    body.innerHTML = `<div class="kg-stats">${[tile('ACC', s.acc.connected ? 'Connected' : 'Not connected', s.acc.projectName ? `${s.acc.projectName}${s.acc.mock ? ' (MOCK)' : ''}` : ''), tile('Files discovered', s.files.discovered, `${s.files.unsupported.length} not processable`),
      tile('Models', `${s.models.processed} / ${s.models.configured}`, `processed / configured · ${s.models.candidates} IFC found`), tile('Documents read', s.documents.processed, `${s.knowledge.people} people · ${s.knowledge.responsibilities} responsibilities`),
      tile('Schedule', s.registers.activities, `activities · ${s.registers.deliverables} deliverables · ${s.registers.prerequisites} links`), tile('Pending validation', s.knowledge.pendingValidation, `${s.knowledge.dependencies} dependencies`)].join('')}</div>
      ${panel({ title: 'What this project supports now', iconName: 'check', bodyCls: 'flush', body: `<table class="pi-table"><tbody>${s.capabilities.map(c => `<tr><td>${esc(c.label)}</td><td>${pill(...(CAP_PILL[c.state] ?? ['unk', c.state]))}</td><td class="pi-small">${esc(c.detail)}</td></tr>`).join('')}</tbody></table>` })}
      ${s.files.unsupported.length ? panel({ title: 'Files that cannot be processed', iconName: 'warning', body: `<ul class="pi-list">${s.files.unsupported.map(u => `<li><span>${esc(u.name)} <span class="pi-muted">— ${esc(u.limitation)}</span></span></li>`).join('')}</ul>` }) : ''}
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-primary" data-go="overview">Open the project</button><span class="pi-small pi-muted">The project can be opened with missing information; each screen shows only what the available information supports.</span></div>`;
  }

  async function render() {
    for (const b of host.querySelectorAll('[data-subtab]')) b.setAttribute('aria-selected', String(b.dataset.subtab === st.step));
    setUrl();
    body.innerHTML = loadingState();
    try { await ({ details, acc, files, models, process: processStep, schedules, knowledge, summary })[st.step](); } catch (error) { if (!st.disposed) body.innerHTML = errorState(error); }
  }

  host.addEventListener('submit', async event => {
    event.preventDefault();
    if (event.target.dataset.form === 'details') await run(() => saveDetails(event.target), event.target.querySelector('button'));
  });
  host.addEventListener('change', async event => {
    const t = event.target;
    if (t.name === 'accp') { st.acc.hubId = t.dataset.hub; st.acc.projectId = t.dataset.proj; st.acc.folders = new Map(); await folders(); }
    if (t.dataset.folder) { if (t.checked) st.acc.folders.set(t.dataset.folder, { id: t.dataset.folder, name: t.dataset.name, path: JSON.parse(t.dataset.fpath) }); else st.acc.folders.delete(t.dataset.folder); }
    if (t.dataset.s === 'register') { st.sched = { register: t.value }; void render(); }
    if (t.dataset.s === 'item') { st.sched.itemId = t.value; st.sched.upload = null; }
    if (t.dataset.s === 'file' && t.files[0]) { const file = t.files[0]; const buf = new Uint8Array(await file.arrayBuffer()); let bin = ''; for (const b of buf) bin += String.fromCharCode(b); st.sched.upload = { name: file.name, data: btoa(bin) }; st.sched.itemId = null; }
  });
  host.addEventListener('click', async event => {
    const t = event.target.closest('button');
    if (!t) return;
    if (t.dataset.subtab) { st.step = t.dataset.subtab; return render(); }
    if (t.dataset.next) return next(t.dataset.next);
    if (t.dataset.go) return app.go(t.dataset.go);
    if (t.dataset.open) { const sub = t.parentElement.querySelector('.setup-sub'); if (sub.innerHTML) { sub.innerHTML = ''; return; } return folders(t.dataset.open, sub); }
    const act = t.dataset.act;
    if (act === 'discover') return picker();
    if (act === 'sync') { if (await run(() => piRequest('/acc/sync', { method: 'POST' }), t)) void render(); return; }
    if (act === 'connect') {
      if (!st.acc.projectId) return;
      if (await run(async () => { await piRequest('/acc/connection', { method: 'PUT', body: { hubId: st.acc.hubId, projectId: st.acc.projectId, folders: [...st.acc.folders.values()] } }); await piRequest('/acc/sync', { method: 'POST' }); }, t)) { await app.refreshProjects?.(); next('files'); }
      return;
    }
    if (act === 'save-files') {
      const overrides = {};
      for (const sel of body.querySelectorAll('[data-cat]')) if (sel.value !== sel.dataset.was) overrides[sel.dataset.cat] = sel.value;
      if (await run(() => piRequest('/acc/files', { method: 'PUT', body: { overrides } }), t)) void render();
      return;
    }
    if (act === 'save-models') {
      const list = [...body.querySelectorAll('[data-model]')].filter(r => r.querySelector('[data-f="use"]').checked).map(r => ({ itemId: r.dataset.model, name: r.querySelector('[data-f="name"]').value, discipline: r.querySelector('[data-f="discipline"]').value,
        code: r.querySelector('[data-f="code"]').value, reference: r.querySelector('[data-f="reference"]').checked }));
      if (await run(() => piRequest('/models', { method: 'PUT', body: { models: list } }), t)) next('process');
      return;
    }
    if (t.dataset.convert) { if (await run(() => piRequest(`/models/${encodeURIComponent(t.dataset.convert)}/prepare${t.dataset.force ? '?force=1' : ''}`, { method: 'POST' }), t)) void render(); return; }
    if (act === 'convert-all') {
      const d = await piRequest('/models');
      if (await run(async () => { for (const m of d.models.filter(x => ['not_converted', 'failed'].includes(x.conversion.state))) await piRequest(`/models/${encodeURIComponent(m.code)}/prepare${m.conversion.state === 'failed' ? '?force=1' : ''}`, { method: 'POST' }); }, t)) void render();
      return;
    }
    if (act === 'read-columns') {
      if (await run(async () => { const src = await sourceBody(); const d = await piRequest(`/intel/registers/${st.sched.register}/suggest`, { method: 'POST', body: src });
        st.sched.suggest = d; st.sched.mapping = d.profile?.mapping ?? d.suggestion; st.sched.result = null; }, t)) void render();
      return;
    }
    if (act === 'preview' || act === 'import') {
      st.sched.mapping = readMapping();
      await run(async () => { const r = await piRequest(`/intel/registers/${st.sched.register}/${act}`, { method: 'POST', body: { ...(await sourceBody()), mapping: st.sched.mapping, ...(act === 'import' ? { acceptPartial: false } : {}) } });
        st.sched.result = resultHtml(r.preview, r.committed); body.querySelector('[data-kg="result"]').innerHTML = st.sched.result; }, t);
      return;
    }
    if (act === 'save-profile') {
      const name = body.querySelector('[data-s="profile"]').value.trim();
      if (!name) return;
      st.sched.mapping = readMapping();
      if (await run(() => piRequest('/intel/import-profiles', { method: 'PUT', body: { name, register: st.sched.register, mapping: st.sched.mapping } }), t)) body.querySelector('[data-msg]').innerHTML = `<span class="pi-text-ok">Template "${esc(name)}" saved.</span>`;
      return;
    }
    if (act === 'ksync') { if (await run(() => piRequest('/intel/knowledge/sync', { method: 'POST', body: {} }), t)) void render(); }
  });
  void render();
  return { destroy() { st.disposed = true; clearTimeout(st.poll); } };
}
