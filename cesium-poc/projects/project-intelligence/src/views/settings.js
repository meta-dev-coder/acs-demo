/**
 * Administration › Project settings: the project and its readiness configuration (personal choices are in
 * Personal settings, src/views/preferences.js).
 *
 *   Project                  the active project (name, kind, time zone, ACC link), other projects, datasets, new project
 *   Readiness configuration  assessment defaults, recovery buffer, unknown-evidence policy, verification evidence, and
 *                            per prerequisite kind: gate policy, applicable disciplines and activity types, passing
 *                            evidence states and the responsible role and team
 *   History                  every saved version of the rule set, who saved it, why, and what changed
 *
 * Everyone can read the configuration. Saving needs configuration rights (the server decides; a role is a perspective,
 * not a right). Protected requirement categories cannot be made advisory, evidence can be tightened but never loosened
 * beyond what counts as positive evidence, and unknown evidence never passes: the controls do not offer those choices
 * and the server refuses them anyway.
 */
import { piRequest, setAdminKey } from '../ui/api.js';
import { esc, fmtTime, icon } from '../ui/dom.js';
import { PERIODS } from '../model/assessment.js';
import { PREREQUISITE_KINDS } from '../model/schema.js';
import { day, emptyState, errorState, loadingState, panel, pill, subtabs } from '../ui/components.js';
import './views.css';

const TABS = [['project', 'Project', 'home'], ['readiness', 'Readiness configuration', 'check'], ['history', 'Version history', 'history']];
const KIND_LABEL = { ...PREREQUISITE_KINDS, activity: 'Predecessor activity' };
const KIND_TAG = { demo: 'Demo scenario', test: 'Test dataset', project: 'Project' };
const FIELD_LABEL = { agreedCorrection: 'Agreed correction', revisedModelRef: 'Revised model', rerunResult: 'Rerun result', verifiedBy: 'Verified by', verifiedOn: 'Verified on' };

/** What changed between two rule sets, as readable lines. */
export function rulesDiff(before, after) {
  if (!before) return ['Initial rule set'];
  const out = [];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (before.recoveryMarginDays !== after.recoveryMarginDays) out.push(`Recovery buffer ${before.recoveryMarginDays} → ${after.recoveryMarginDays} days`);
  if (before.lookaheadDays !== after.lookaheadDays) out.push(`Default look-ahead ${before.lookaheadDays} → ${after.lookaheadDays} days`);
  if (before.unknownEvidence !== after.unknownEvidence) out.push(`Unknown evidence: ${before.unknownEvidence} → ${after.unknownEvidence}`);
  if (!same(before.verificationFields, after.verificationFields)) out.push(`Verified closure needs: ${after.verificationFields.map(f => FIELD_LABEL[f] ?? f).join(', ')}`);
  for (const [kind, p] of Object.entries(after.policies ?? {})) {
    const b = before.policies?.[kind] ?? {};
    const label = KIND_LABEL[kind] ?? kind;
    if (b.gate !== p.gate) out.push(`${label}: gate ${b.gate ?? 'as-mapped'} → ${p.gate}`);
    if (!same(b.disciplines ?? [], p.disciplines)) out.push(`${label}: applies to ${p.disciplines.length ? p.disciplines.join(', ') : 'all disciplines'}`);
    if (!same(b.activityTypes ?? [], p.activityTypes)) out.push(`${label}: activity types ${p.activityTypes.length ? p.activityTypes.join(', ') : 'all'}`);
    if (!same(b.passStates ?? [], p.passStates)) out.push(`${label}: passes on ${p.passStates.join(', ')}`);
    if ((b.responsibleRole ?? '') !== p.responsibleRole) out.push(`${label}: responsible ${p.responsibleRole}`);
    if ((b.team ?? '') !== p.team) out.push(`${label}: team ${p.team}`);
  }
  return out.length ? out : ['No rule changes'];
}

export function mountSettings({ host, app }) {
  const params = new URLSearchParams(location.search);
  const st = { tab: TABS.some(t => t[0] === params.get('tab')) ? params.get('tab') : 'project', config: null, projects: null, disposed: false, draft: null };
  host.innerHTML = `<section class="pi-page set">
    <header class="pi-pagehead"><div><h1>Project settings</h1><div class="pi-pagehead-meta">Administration · ${esc(app.project?.name ?? 'no project')} · personal choices are in Personal settings</div></div></header>
    ${subtabs(TABS, st.tab)}
    <div class="set-body"></div></section>`;
  const body = host.querySelector('.set-body');
  const setUrl = () => { const p = new URLSearchParams(location.search); p.set('tab', st.tab); history.replaceState(null, '', `?${p}`); };

  const rightsBanner = c => (c.canEdit ? `<p class="pi-alert pi-tone-info">${icon('lock', 14)} You can change this configuration (${esc(c.editBasis)}). Every save is a new version; nothing is overwritten.</p>`
    : `<div class="pi-alert pi-tone-warn set-rights">${icon('lock', 14)} Read-only. ${esc(c.editReason)}
        <form class="set-key" data-form="key"><input type="password" autocomplete="off" placeholder="Administrator key" aria-label="Administrator key"><button type="submit" class="pi-btn pi-btn-sm">Unlock</button></form></div>`);

  // ------------------------------------------------------------------ project
  function projectTab() {
    const p = app.project, list = st.projects, can = st.projects.canConfigure;
    if (!p) {
      body.innerHTML = `<div class="set-grid">${panel({ title: 'No project yet', iconName: 'home', body: `<p class="pi-small">Load a dataset or create a project to begin.</p>${datasets(list)}${can ? createForm() : ''}` })}</div>`;
      return;
    }
    const acc = p.acc;
    const accText = { linked: `Linked to ACC project <b>${esc(acc.projectName)}</b>. Its files and BIM models are used for this project.`,
      not_linked: 'Not linked to an ACC project. No ACC files or BIM models are used.',
      other_acc_project: `Linked to <b>${esc(acc.projectName)}</b>, but ACC is now mapped to <b>${esc(acc.currentProjectName)}</b>. Nothing from that ACC project is used for this project.`,
      acc_not_mapped: `Linked to <b>${esc(acc.projectName)}</b>, which is not connected.` }[acc.state];
    body.innerHTML = `<div class="set-grid">
      ${panel({ title: 'Active project', iconName: 'home', body: `<dl class="pi-dl">
          <dt>Name</dt><dd><b>${esc(p.name)}</b> ${pill(p.kind === 'project' ? 'info' : 'unk', KIND_TAG[p.kind] ?? p.kind)}</dd>
          <dt>Project ID</dt><dd class="pi-mono">${esc(p.id)}</dd>
          <dt>Time zone</dt><dd>${esc(p.timezone)} · today there is ${esc(day(p.localToday))}</dd>
          <dt>Records</dt><dd>${p.recordCount} · rule set v${p.rulesVersion}</dd>
          <dt>ACC</dt><dd class="pi-small">${accText}</dd>
          ${p.savedViews?.overviewCut ? `<dt>Saved views</dt><dd class="pi-small">${esc(p.savedViews.overviewCut.note ?? `Overview cut above ${p.savedViews.overviewCut.storey}`)}</dd>` : ''}
          ${p.disclosure ? `<dt>Disclosure</dt><dd class="pi-small">${esc(p.disclosure)}</dd>` : ''}</dl>
        ${can ? `<div class="pi-actions">${acc.state !== 'linked' && acc.currentProjectId ? `<button type="button" class="pi-btn pi-btn-sm" data-act="link-acc">${icon('link', 15)} Link to ${esc(acc.currentProjectName)}</button>` : ''}${acc.projectId ? '<button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-act="unlink-acc">Unlink ACC</button>' : ''}</div>` : ''}` })}
      ${panel({ title: 'Projects', iconName: 'layers', bodyCls: 'flush', body: `<ul class="pi-list set-projects">${list.projects.map(x => `<li class="${x.id === p.id ? 'current' : ''}">
          <span class="pi-grow"><b>${esc(x.name)}</b><br><span class="pi-small pi-muted">${esc(KIND_TAG[x.kind] ?? x.kind)} · ${x.recordCount} records · ${esc(x.acc.state === 'linked' ? `ACC ${x.acc.projectName}` : 'no ACC link')}</span></span>
          ${x.id === p.id ? pill('ok', 'Open') : `<button type="button" class="pi-btn pi-btn-sm" data-open-project="${esc(x.id)}">Open</button>`}
          ${can && x.id !== p.id && x.kind !== 'demo' ? `<button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-delete-project="${esc(x.id)}" title="Remove this project and all its records">Remove</button>` : ''}</li>`).join('')}</ul>` })}
      ${panel({ title: 'Datasets', iconName: 'upload', body: `${datasets(list)}${can ? createForm() : '<p class="pi-small pi-muted">Creating projects needs configuration rights.</p>'}` })}
    </div>`;
  }
  const datasets = list => `<ul class="pi-list">${list.fixtures.map(f => `<li><span class="pi-grow">${esc(f.name)} <span class="pi-small pi-muted">· ${esc(KIND_TAG[f.kind] ?? f.kind)}</span></span>
      ${f.loaded ? `<button type="button" class="pi-btn pi-btn-sm" data-open-project="${esc(f.projectId)}">Open</button>` : `<button type="button" class="pi-btn pi-btn-sm" data-load-fixture="${esc(f.id)}">Load as its own project</button>`}</li>`).join('')}</ul>
    <p class="pi-small pi-muted">Each dataset loads into a separate project; records, mappings and rules are never shared between projects.</p>`;
  const createForm = () => `<form class="set-create" data-form="create"><p class="pi-section-title">New project</p>
      <p class="pi-small">Use the guided setup to connect ACC, choose models and map schedules: <button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-act="new-guided">New project (guided setup)</button></p>
      <p class="pi-small pi-muted">Or create an empty project only:</p>
      <label class="pi-field">Name<input name="name" required maxlength="80"></label>
      <label class="pi-field">Time zone<input name="timezone" value="${esc(Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC')}" required></label>
      <div class="pi-actions"><button type="submit" class="pi-btn pi-btn-primary pi-btn-sm">Create project</button><span class="pi-small pi-text-bad" data-msg="create"></span></div></form>`;

  // ------------------------------------------------------------------ readiness
  function readinessTab() {
    const c = st.config, r = st.draft, cat = c.catalogue, can = c.canEdit, dis = can ? '' : 'disabled';
    const a = app.project.assessment ?? {};
    const multi = (kind, key, values, chosen) => `<details class="set-multi"><summary>${chosen.length ? esc(chosen.join(', ')) : `All ${key === 'disciplines' ? 'disciplines' : 'types'}`}</summary>
      <div>${values.length ? values.map(v => `<label class="pi-check"><input type="checkbox" data-pol="${kind}" data-key="${key}" value="${esc(v)}" ${chosen.includes(v) ? 'checked' : ''} ${dis}> ${esc(v)}</label>`).join('') : '<span class="pi-small pi-muted">None in the schedule</span>'}</div></details>`;
    const row = kind => {
      const p = r.policies[kind], d = cat.kinds[kind];
      const prot = cat.protectedCategories.includes(d.category);
      return `<tr>
        <td><b>${esc(KIND_LABEL[kind] ?? kind)}</b></td>
        <td><span class="pi-tag${prot ? ' protected' : ''}" title="${prot ? 'Protected: a mandatory requirement of this category cannot be made advisory' : ''}">${prot ? `${icon('lock', 12)} ` : ''}${esc(d.category)}</span></td>
        <td><select data-pol="${kind}" data-key="gate" ${dis} aria-label="Gate policy for ${esc(kind)}">${cat.gatePolicies.map(g => `<option value="${g}" ${p.gate === g ? 'selected' : ''} ${g === 'Advisory' && prot ? 'disabled' : ''}>${g === 'as-mapped' ? 'As mapped' : g === 'Mandatory' ? 'Always mandatory' : 'Advisory'}${g === 'Advisory' && prot ? ' (protected)' : ''}</option>`).join('')}</select></td>
        <td>${multi(kind, 'disciplines', cat.disciplines, p.disciplines)}</td>
        <td>${multi(kind, 'activityTypes', cat.activityTypes, p.activityTypes)}</td>
        <td><div class="set-states">${d.passCeiling.map(v => `<label class="pi-check"><input type="checkbox" data-pol="${kind}" data-key="passStates" value="${esc(v)}" ${p.passStates.includes(v) ? 'checked' : ''} ${dis}> ${esc(v)}</label>`).join('')}</div></td>
        <td><input data-pol="${kind}" data-key="responsibleRole" value="${esc(p.responsibleRole)}" ${dis} aria-label="Responsible role for ${esc(kind)}"></td>
        <td><input data-pol="${kind}" data-key="team" value="${esc(p.team)}" ${dis} aria-label="Team for ${esc(kind)}"></td></tr>`;
    };
    body.innerHTML = `<div class="set-cfg">
      ${rightsBanner(c)}
      <div class="set-cfg-top">
        ${panel({ title: 'Assessment defaults', iconName: 'calendar', body: `
          <div class="set-row"><label class="pi-field">Mode<select data-a="mode" ${dis}><option value="scenario" ${a.mode !== 'live' ? 'selected' : ''}>Scenario date</option><option value="live" ${a.mode === 'live' ? 'selected' : ''}>Current date (project local date)</option></select></label>
            <label class="pi-field">Scenario as-of date<input type="date" data-a="asOf" value="${esc(a.asOf ?? '')}" ${dis}></label>
            <label class="pi-field">Default period<select data-a="period" ${dis}>${PERIODS.filter(x => x.id !== 'custom').map(x => `<option value="${x.id}" ${a.period === x.id ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label></div>
          <p class="pi-small pi-muted">What everyone sees first. Each user can choose another period, date or filters in the assessment toolbar; that choice is kept in their browser.</p>` })}
        ${panel({ title: 'Evidence and buffers', iconName: 'check', body: `
          <div class="set-row"><label class="pi-field">Recovery buffer (days)<input type="number" min="0" max="30" step="1" data-r="recoveryMarginDays" value="${r.recoveryMarginDays}" ${dis}></label>
            <label class="pi-field">Unknown evidence<select data-r="unknownEvidence" ${dis}>${Object.entries(cat.unknownPolicies).map(([k, v]) => `<option value="${k}" ${r.unknownEvidence === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label></div>
          <div class="pi-field">Verified closure of a coordination issue needs<div class="set-states">${cat.verificationFields.map(f => { const min = cat.minimumVerificationFields.includes(f); return `<label class="pi-check" title="${min ? 'Always required' : ''}"><input type="checkbox" data-r="verificationFields" value="${f}" ${r.verificationFields.includes(f) ? 'checked' : ''} ${min || !can ? 'disabled' : ''}> ${esc(FIELD_LABEL[f] ?? f)}${min ? ` ${icon('lock', 11)}` : ''}</label>`; }).join('')}</div></div>
          <p class="pi-small pi-muted">A mandatory prerequisite is a risk, not a blocker, only when its committed recovery date lands at least the buffer before it is needed. Unknown evidence never passes.</p>` })}
      </div>
      ${panel({ title: 'Prerequisite rules', iconName: 'assignment', bodyCls: 'flush pi-panel-scroll', actions: `<span class="pi-small pi-muted">Rule set ${esc(r.id)} · version ${c.version}</span>`, body: `<table class="pi-table set-rules">
        <thead><tr><th>Prerequisite</th><th>Category</th><th>Gate</th><th>Applies to disciplines</th><th>Activity types</th><th>Passing evidence</th><th>Responsible role</th><th>Team</th></tr></thead>
        <tbody>${Object.keys(r.policies).map(row).join('')}</tbody></table>` })}
      <div class="set-save">${can ? `<input data-note placeholder="Why is this changing? (kept in the version history)" maxlength="500" aria-label="Change note">
        <button type="button" class="pi-btn" data-act="discard">Discard changes</button><button type="button" class="pi-btn pi-btn-primary" data-act="save-rules">${icon('check', 16)} Save as version ${c.version + 1}</button>` : ''}
        <span class="pi-small" data-msg="save"></span></div>
      <p class="pi-small pi-muted">"As mapped" keeps the gate from the Activity-to-Deliverable register. "Always mandatory" raises advisory links of that kind (within the chosen disciplines and activity types). Contractual, engineering and safety requirements cannot be made advisory here; that needs a change to the source register.</p>
    </div>`;
  }

  // ------------------------------------------------------------------ history
  function historyTab() {
    const h = st.config.history;
    body.innerHTML = panel({ title: `Rule-set versions · ${esc(app.project.name)}`, iconName: 'history', bodyCls: 'flush pi-panel-scroll', body: h.length ? `<table class="pi-table"><thead><tr><th>Version</th><th>Saved</th><th>By</th><th>Note</th><th>Changes</th></tr></thead><tbody>
      ${h.map((v, i) => `<tr><td><b>v${v.version}</b>${i === 0 ? ` ${pill('ok', 'Current')}` : ''}</td><td class="pi-small">${esc(fmtTime(v.changedAt))}</td><td class="pi-small">${esc(v.changedBy ?? '—')}</td><td class="pi-small">${esc(v.note ?? '')}</td>
        <td class="pi-small"><ul class="set-diff">${rulesDiff(h[i + 1]?.rules, v.rules).map(line => `<li>${esc(line)}</li>`).join('')}</ul></td></tr>`).join('')}</tbody></table>`
      : emptyState({ icon: 'history', title: 'No saved versions', text: 'The platform defaults apply until a rule set is saved.' }) });
  }

  // ------------------------------------------------------------------ shell
  async function render() {
    for (const b of host.querySelectorAll('[data-subtab]')) b.setAttribute('aria-selected', String(b.dataset.subtab === st.tab));
    setUrl();
    body.innerHTML = loadingState();
    try {
      st.projects = await piRequest('/intel/projects');
      if (app.project && st.tab !== 'project') { st.config = await piRequest('/intel/config'); st.draft = structuredClone(st.config.rules); }
    } catch (error) { body.innerHTML = errorState(error); return; }
    if (st.disposed) return;
    if (!app.project && st.tab !== 'project') { st.tab = 'project'; return render(); }
    ({ project: projectTab, readiness: readinessTab, history: historyTab })[st.tab]();
  }

  const onChange = event => {
    const t = event.target;
    if (!st.draft) return;
    if (t.dataset.pol) {
      const p = st.draft.policies[t.dataset.pol], key = t.dataset.key;
      if (['disciplines', 'activityTypes', 'passStates'].includes(key)) {
        const set = new Set(p[key]); if (t.checked) set.add(t.value); else set.delete(t.value);
        p[key] = [...set];
        if (key !== 'passStates') { const summary = t.closest('details')?.querySelector('summary'); if (summary) summary.textContent = p[key].length ? p[key].join(', ') : `All ${key === 'disciplines' ? 'disciplines' : 'types'}`; }
      } else p[key] = t.value;
    } else if (t.dataset.r === 'verificationFields') {
      const set = new Set(st.draft.verificationFields); if (t.checked) set.add(t.value); else set.delete(t.value);
      st.draft.verificationFields = st.config.catalogue.verificationFields.filter(f => set.has(f));
    } else if (t.dataset.r === 'recoveryMarginDays') st.draft.recoveryMarginDays = Number(t.value);
    else if (t.dataset.r) st.draft[t.dataset.r] = t.value;
  };
  const onClick = async event => {
    const t = event.target.closest('button');
    if (!t) return;
    if (t.dataset.subtab) { st.tab = t.dataset.subtab; return render(); }
    if (t.dataset.openProject) return app.switchProject(t.dataset.openProject);
    const run = async (fn, after = render) => { t.disabled = true; try { await fn(); } catch (error) { alert(error.message); t.disabled = false; return; } await after(); };
    if (t.dataset.loadFixture) return run(async () => { const r = await piRequest(`/intel/fixtures/${encodeURIComponent(t.dataset.loadFixture)}/load`, { method: 'POST' }); app.switchProject(r.project.id); }, async () => {});
    if (t.dataset.deleteProject && confirm('Remove this project and every record, mapping and rule version in it? This cannot be undone.')) return run(() => piRequest(`/intel/projects/${encodeURIComponent(t.dataset.deleteProject)}`, { method: 'DELETE' }), async () => { await app.refreshProjects(); await render(); });
    if (t.dataset.act === 'new-guided') return app.go('setup', { new: '1' });
    if (t.dataset.act === 'link-acc' || t.dataset.act === 'unlink-acc') return run(() => piRequest(`/intel/projects/${encodeURIComponent(app.project.id)}`, { method: 'PUT', body: { linkAcc: t.dataset.act === 'link-acc' } }), () => app.switchProject(app.project.id));
    if (t.dataset.act === 'discard') { st.draft = structuredClone(st.config.rules); return readinessTab(); }
    if (t.dataset.act === 'save-rules') {
      const msg = body.querySelector('[data-msg="save"]');
      const assessment = { mode: body.querySelector('[data-a="mode"]').value, asOf: body.querySelector('[data-a="asOf"]').value || null, period: body.querySelector('[data-a="period"]').value };
      const note = body.querySelector('[data-note]').value.trim();
      t.disabled = true;
      try {
        if (JSON.stringify(assessment) !== JSON.stringify({ mode: app.project.assessment?.mode, asOf: app.project.assessment?.asOf ?? null, period: app.project.assessment?.period })) {
          await piRequest(`/intel/projects/${encodeURIComponent(app.project.id)}`, { method: 'PUT', body: { assessment } });
        }
        const saved = await piRequest('/intel/config', { method: 'PUT', body: { rules: st.draft, note: note || 'Rule set updated' } });
        await app.refreshProjects();
        st.config = saved; st.draft = structuredClone(saved.rules);
        readinessTab();
        body.querySelector('[data-msg="save"]').innerHTML = `<span class="pi-text-ok">Saved as version ${saved.version}. Every assessment now uses it.</span>`;
      } catch (error) {
        t.disabled = false;
        msg.innerHTML = `<span class="pi-text-bad">${esc(error.message)}</span>`;
      }
    }
  };
  const onSubmit = async event => {
    event.preventDefault();
    const f = event.target;
    if (f.dataset.form === 'key') { setAdminKey(f.querySelector('input').value); return render(); }
    if (f.dataset.form === 'create') {
      try {
        const r = await piRequest('/intel/projects', { method: 'POST', body: { name: f.elements.name.value, timezone: f.elements.timezone.value } });
        app.switchProject(r.project.id);
      } catch (error) { f.querySelector('[data-msg="create"]').textContent = error.message; }
    }
  };
  host.addEventListener('change', onChange);
  host.addEventListener('click', onClick);
  host.addEventListener('submit', onSubmit);
  void render();
  return { destroy() { st.disposed = true; } };
}
