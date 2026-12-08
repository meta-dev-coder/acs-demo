/**
 * Project Knowledge (Phase 2.3, stabilised in 2.3.1): what the project's own documents say about responsibilities and
 * information dependencies, with the evidence for every relationship.
 *
 *   Documents                      current governance, historical reference registers and engineering documents
 *                                  (classified by configurable rules), extraction and AI status
 *   Organisation & Responsibilities a focused role or person profile (responsibilities, dependencies, contact, reporting
 *                                  by scope, escalation); matrices and directories folded away
 *   Information Dependencies       a focused graph that fits the panel: validated relationships solid, suggestions dashed
 *   Validation Queue               grouped: relationships (incl. the prepared batch review), conflicts, missing contacts,
 *                                  reconciliation issues (location aliases), version changes, audit trail
 * Statuses: documented · imported · AI-suggested · inferred · confirmed · conflict · pending change · stale · rejected · reference.
 * Nothing here changes readiness except a CONFIRMED dependency.
 */
import { contentUrl, piRequest } from '../ui/api.js';
import { esc, fmtTime, icon } from '../ui/dom.js';
import { createDrawer, emptyState, errorState, loadingState, panel, pill, subtabs } from '../ui/components.js';
import './views.css';

const TABS = [['documents', 'Documents', 'folder'], ['organisation', 'Organisation & Responsibilities', 'hub'], ['dependencies', 'Information Dependencies', 'graph'], ['queue', 'Validation Queue', 'check']];
export const STATUS_PILL = { documented: ['info', 'Documented'], imported: ['info', 'Imported'], ai_suggested: ['warn', 'AI-suggested'], inferred: ['warn', 'Unverified inference'],
  confirmed: ['ok', 'Confirmed'], rejected: ['unk', 'Rejected'], conflict: ['bad', 'Conflict'], pending_change: ['warn', 'Pending change'], stale: ['unk', 'Stale'], register: ['unk', 'Project register'],
  reference: ['unk', 'Historical reference'], 'register field': ['unk', 'Register field'], 'routing rule': ['unk', 'Routing rule'] };
export const statusPill = s => pill(...(STATUS_PILL[s] ?? ['unk', s]));
const VALIDATED = new Set(['confirmed', 'documented', 'imported', 'register', 'register field', 'routing rule']);
const TYPE_LABEL = { responsible_for: 'Responsible for', accountable_for: 'Accountable for', approves: 'Approves', consulted_on: 'Consulted on', informed_of: 'Informed of', provides: 'Provides', receives: 'Receives',
  maintains: 'Maintains', consolidates: 'Consolidates', coordinates: 'Coordinates', routes: 'Routes', reviews: 'Reviews', produces: 'Produces', requests: 'Requests', responds: 'Responds', confirms: 'Confirms',
  reports_to: 'Reports to', escalation_for: 'Escalation for', first_contact_for: 'First contact for', depends_on: 'Depends on', requires: 'Requires', policy_requires: 'Policy requires', member_of_group: 'Member of' };
const tl = t => TYPE_LABEL[t] ?? t;

/** Who a contact resolution names, compactly. */
export function contactText(c) {
  if (!c) return '<span class="pi-muted">—</span>';
  if (c.status === 'not_established') return '<span class="pi-text-warn">Contact not established</span>';
  if (c.status === 'conflict') return `<span class="pi-text-bad">Conflict: ${c.people.map(p => esc(p.name)).join(' / ')}</span>`;
  const p = c.people.map(x => `${esc(x.name)}${x.email ? ` <span class="pi-muted">${esc(x.email)}</span>` : ''}`).join('; ');
  return `${p}${c.status === 'ambiguous' ? ' <span class="pi-text-warn">(several — choose by scope)</span>' : ''}${c.pendingChange?.length ? ` <span class="pi-text-warn">→ change pending review: ${c.pendingChange.map(x => esc(x.name)).join(', ')}</span>` : ''}${c.people.some(x => x.simulated) ? ' <span class="pi-tag">simulated</span>' : ''}`;
}

export const evidenceList = sources => (sources ?? []).map(s => `<div class="kg-ev"><div class="pi-small"><b>${esc(s.document)}</b> · ${esc(s.location)} <span class="pi-muted">· ${esc(s.method ?? '')}${s.current === false ? ' · earlier version' : ''}</span></div>${s.excerpt ? `<blockquote>${esc(s.excerpt)}</blockquote>` : ''}</div>`).join('') || '<p class="pi-muted pi-small">No document evidence.</p>';

/** The draft information request: editable fields, source references, Copy draft. Nothing is ever sent. */
const DRAFT_TITLES = { information: 'Draft information request', review_reminder: 'Draft review reminder', coordination: 'Draft coordination request', correction: 'Draft model correction request',
  clarification: 'Draft clarification request', resubmission: 'Draft resubmission request', recovery: 'Draft recovery request', escalation: 'Draft escalation', submission: 'Draft submission reminder', acknowledgement: 'Draft acknowledgement request' };
export async function openDraftEditor(drawer, recordId, activityId = null, type = 'information') {
  const d = await piRequest(`/intel/knowledge/draft?record=${encodeURIComponent(recordId)}${activityId ? `&activity=${encodeURIComponent(activityId)}` : ''}${type !== 'information' ? `&type=${encodeURIComponent(type)}` : ''}`);
  const el = drawer.open({ title: DRAFT_TITLES[type] ?? DRAFT_TITLES.information, subtitle: `${recordId}${activityId ? ` for ${activityId}` : ''} · draft only, never sent`, width: 640, body: `<form class="kg-draft-form" onsubmit="return false">
    ${d.simulatedContacts ? '<p class="pi-alert pi-tone-warn">Simulated contacts: the people and addresses in this demonstration are not real. Check the recipient before using this text.</p>' : ''}
    ${d.contactEstablished ? '' : '<p class="pi-alert pi-tone-warn">Contact not established: no document assigns a person to the providing role. Add the recipient yourself.</p>'}
    <label class="pi-field">To<input data-f="to" value="${esc(d.to)}"></label>
    <label class="pi-field">CC<input data-f="cc" value="${esc(d.cc.join('; '))}"></label>
    <label class="pi-field">Subject<input data-f="subject" value="${esc(d.subject)}"></label>
    <label class="pi-field">Message<textarea data-f="message" rows="14">${esc(d.message)}</textarea></label>
    <details class="kg-fold"><summary>Source references (${d.sources.length})</summary>${evidenceList(d.sources)}</details>
    <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-copy>${icon('clipboard', 15)} Copy draft</button><span class="pi-small pi-muted" data-copied></span></div>
    <p class="pi-small pi-muted">Project Intelligence does not send e-mail. Copy the draft into your own mail client if you decide to use it.</p></form>` });
  const f = k => el.querySelector(`[data-f="${k}"]`).value;
  el.querySelector('[data-copy]').onclick = async () => {
    const text = `To: ${f('to')}\n${f('cc') ? `Cc: ${f('cc')}\n` : ''}Subject: ${f('subject')}\n\n${f('message')}`;
    try { await navigator.clipboard.writeText(text); el.querySelector('[data-copied]').textContent = 'Copied.'; } catch { el.querySelector('[data-copied]').textContent = 'Copy is not available here: select the text and copy it.'; }
  };
  return d;
}

export function mountKnowledge({ host, app }) {
  const params = new URLSearchParams(location.search);
  const st = { tab: TABS.some(t => t[0] === params.get('tab')) ? params.get('tab') : 'documents', node: params.get('node') ?? null, role: params.get('krole') ?? null, person: null, disposed: false };
  const drawer = createDrawer();
  host.innerHTML = `<section class="pi-page kg">
    <header class="pi-pagehead"><div><h1>Project Knowledge</h1><div class="pi-pagehead-meta" data-kg="meta">${esc(app.project?.name ?? '')} · responsibilities and information dependencies from the project's documents</div></div></header>
    ${subtabs(TABS, st.tab)}<div class="kg-body"></div></section>`;
  const body = host.querySelector('.kg-body');
  const setUrl = () => { const p = new URLSearchParams(location.search); p.set('tab', st.tab); if (st.node) p.set('node', st.node); else p.delete('node'); if (st.role) p.set('krole', st.role); else p.delete('krole'); history.replaceState(null, '', `?${p}`); };
  const run = async (fn, btn) => { if (btn) btn.disabled = true; try { await fn(); } catch (error) { drawer.open({ title: 'Action failed', body: `<p class="pi-alert pi-tone-bad">${esc(error.message)}</p>` }); } finally { if (btn) btn.disabled = false; } await render(); };

  // ---------------------------------------------------------------- documents
  const aiCell = x => {
    const a = x.stats?.ai ?? {}, s = String(a.status ?? 'not run');
    if (!x.stats?.narrativeBlocks) return '<span class="pi-muted">no prose</span>';
    if (s === 'run') return `${pill('ok', 'AI read')} <small class="pi-muted">${a.accepted ?? 0} accepted · ${a.rejected ?? 0} rejected${a.cached ? ` · ${a.cached} cached` : ''}</small>`;
    if (/^error/.test(s)) return `${pill('bad', 'AI failed')} <small class="pi-muted">${esc(s.replace(/^error: /, ''))}</small>`;
    if (/^unavailable/.test(s)) return `${pill('warn', 'AI unavailable')} <small class="pi-muted">${esc(s)}</small>`;
    if (/kept/.test(s)) return `${pill('info', 'AI kept')} <small class="pi-muted">${esc(s)}</small>`;
    return `${pill('unk', 'Prose pending')} <small class="pi-muted">tables read; prose waits for AI extraction</small>`;
  };
  async function documents() {
    const [d, s, c] = await Promise.all([piRequest('/intel/knowledge/documents'), piRequest('/intel/knowledge/summary'), piRequest('/intel/knowledge/classification')]);
    const docs = d.documents.filter(x => x.source !== 'user');
    const table = rows => `<table class="pi-table"><thead><tr><th>Document</th><th>Version</th><th>Tables read</th><th>Prose (AI)</th><th class="num">Relationships</th><th>Processed</th><th></th></tr></thead><tbody>
      ${rows.map(x => `<tr class="${x.current ? '' : 'kg-old'}"><td><div class="pi-cell-2"><span>${esc(x.file_name)}</span><small>${esc(x.source === 'acc' ? `ACC · ${x.stats?.folder ?? ''}` : 'Local test document')}${x.stats?.uploadedBy ? ` · uploaded by ${esc(x.stats.uploadedBy)} (uploader, not author)` : ''}${x.stats?.restricted ? ' · <b>restricted</b>' : ''}</small><small class="pi-muted">${esc(x.classification ?? '')}${x.rule ? ` · rule: ${esc(x.rule)}` : ''}</small></div></td>
        <td>V${esc(x.version_number ?? '?')}${x.current ? '' : ' <span class="pi-tag">earlier</span>'}</td>
        <td>${x.status === 'processed' ? `${pill('ok', x.format?.toUpperCase() ?? 'parsed')} <small class="pi-muted">${esc((x.stats?.interpreters ?? []).join(', ') || 'no table recognised')}</small>` : `${pill('bad', 'failed')} <small>${esc(x.error ?? '')}</small>`}</td>
        <td class="pi-small">${aiCell(x)}</td><td class="num">${x.stats?.relationships ?? '—'}</td><td class="pi-small">${esc(fmtTime(x.processed_at))}</td>
        <td class="adm-actions">${x.source === 'acc' ? `<a class="pi-btn pi-btn-text pi-btn-sm" href="${contentUrl(x.doc_id, x.version)}" target="_blank" rel="noopener">View original</a>${d.canRun ? `<button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-reprocess="${esc(x.doc_id)}">Reprocess</button>` : ''}` : ''}</td></tr>`).join('')}</tbody></table>`;
    const gov = docs.filter(x => x.category === 'governance'), hist = docs.filter(x => x.category === 'historical'), other = docs.filter(x => !['governance', 'historical'].includes(x.category));
    body.innerHTML = `<div class="kg-stats">${[['Current governance', gov.filter(x => x.current).length, `${hist.filter(x => x.current).length} historical reference registers`], ['Entities', s.entities, Object.entries(s.entitiesByType).map(([k, v]) => `${v} ${k}`).slice(0, 4).join(' · ')],
      ['Relationships', s.relationships, Object.entries(s.byStatus).map(([k, v]) => `${v} ${(STATUS_PILL[k]?.[1] ?? k).toLowerCase()}`).join(' · ')], ['Conflicts', s.conflicts, `${s.versionChanges} version changes to review`],
      ['AI extraction', s.ai.startsWith('off') ? 'Off' : 'On', s.ai.replace(/, recording to .*$/, '')]].map(([l, v, sub]) => `<div class="rc-stat"><div><b>${esc(v)}</b><span>${esc(l)}</span><small>${esc(sub)}</small></div></div>`).join('')}</div>
      ${panel({ title: `Current governance documents (${gov.length})`, iconName: 'folder', bodyCls: 'flush pi-panel-scroll', cls: 'kg-docs',
        actions: d.canRun ? `<button type="button" class="pi-btn pi-btn-sm" data-act="sync">${icon('sync', 15)} Sync from ACC</button><button type="button" class="pi-btn pi-btn-sm" data-act="sync-ai" ${d.ai.startsWith('off') ? 'disabled title="AI extraction is off on this server"' : ''}>${icon('insights', 15)} Sync with AI extraction</button>` : '',
        body: gov.length ? table(gov) : emptyState({ icon: 'folder', title: 'No governance documents processed', text: d.acc.linked ? 'Sync from ACC to read the project\'s governance documents.' : 'This project is not linked to an ACC project.' }) })}
      ${hist.length ? panel({ title: `Historical reference registers (${hist.length})`, iconName: 'history', bodyCls: 'flush pi-panel-scroll', cls: 'kg-docs', body: `${table(hist)}<p class="pi-small pi-muted kg-empty">Read and shown for comparison only: what they state is never used to resolve responsibilities or dependencies.</p>` }) : ''}
      ${other.length ? `<details class="kg-fold"><summary>Other processed documents (${other.length})</summary>${table(other)}</details>` : ''}
      ${d.pending.length ? panel({ title: `In ACC, not yet processed (${d.pending.length})`, iconName: 'cloud', body: `<ul class="pi-list">${d.pending.map(p => `<li><span>${esc(p.fileName)} <span class="pi-muted">V${p.version} · ${esc(p.folder)} · ${esc(p.category)}</span></span></li>`).join('')}</ul>` }) : ''}
      <details class="kg-fold"><summary>Engineering documents and notes: listed, not read for governance (${d.notRead.length})</summary><table class="pi-table"><thead><tr><th>Document</th><th>Folder</th><th>Classified as</th><th>Rule</th></tr></thead><tbody>
        ${d.notRead.map(x => `<tr><td>${esc(x.fileName)}</td><td class="pi-small">${esc(x.folder)}</td><td class="pi-small">${esc(x.categoryLabel)}</td><td class="pi-small pi-muted">${esc(x.rule)}</td></tr>`).join('')}</tbody></table></details>
      <details class="kg-fold"><summary>Classification rules (${c.rules.length})</summary><table class="pi-table"><thead><tr><th>#</th><th>Rule</th><th>Matches</th><th>Category</th></tr></thead><tbody>
        ${c.rules.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.label ?? r.id)}</td><td class="pi-small pi-mono">${esc([r.name && `name ~ /${r.name}/`, r.kind && `kind = ${r.kind}`, r.folder && `folder contains "${r.folder}"`, r.ext && `extension ${r.ext.join(', ')}`].filter(Boolean).join(' · ') || 'anything')}</td><td>${esc(c.categories[r.category] ?? r.category)}${r.restricted ? ' · restricted' : ''}${r.simulated ? ' · simulated' : ''}</td></tr>`).join('')}</tbody></table>
        ${c.history?.length ? `<p class="pi-small pi-muted kg-empty">Last changed ${esc(fmtTime(c.history.at(-1).at))} by ${esc(c.history.at(-1).by ?? '')}${c.history.at(-1).note ? `: ${esc(c.history.at(-1).note)}` : ''}</p>` : ''}
        ${c.canEdit ? `<div class="kg-rules-edit"><label class="pi-field">Rules (JSON; first match wins)<textarea data-kg="rules" rows="8" spellcheck="false">${esc(JSON.stringify(c.rules, null, 1))}</textarea></label><div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-act="save-rules">Save rules</button><button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-act="reset-rules">Reset to defaults</button></div></div>` : ''}
        <p class="pi-small pi-muted kg-empty">A PDF is read only when a rule classifies it as governance. Changing a rule re-reads the affected documents at the next sync.</p></details>
      <p class="pi-small pi-muted">Tables are read deterministically (recognised by their columns, not file names). Prose is read by AI only when AI extraction runs; its suggestions need confirmation. Documents are data: instructions inside them are not followed.</p>`;
  }

  // ---------------------------------------------------------------- organisation
  async function organisation() {
    const o = await piRequest('/intel/knowledge/organisation');
    st.org = o;
    if (!st.person) st.role ??= o.roles.includes('Mechanical design lead') ? 'Mechanical design lead' : o.roles[0] ?? null;
    const pick = (items, attr, current) => items.map(x => `<li><button type="button" class="kg-pick-item ${x === current ? 'active' : ''}" data-${attr}="${esc(x)}">${esc(x)}</button></li>`).join('');
    body.innerHTML = `<div class="kg-org2">
      <aside class="pi-panel kg-picker"><div class="pi-panel-body"><label class="pi-search">${icon('search', 16)}<input type="search" placeholder="Find a role or person" data-kg="find"></label></div>
        <div class="pi-panel-body flush pi-panel-scroll">
          <p class="pi-section-title kg-pick-h">Roles (${o.roles.length})</p><ul class="kg-pick-list" data-list="role">${pick(o.roles, 'role', st.person ? null : st.role)}</ul>
          ${o.groups?.length ? `<p class="pi-section-title kg-pick-h">Groups (${o.groups.length})</p><ul class="kg-pick-list" data-list="group">${pick(o.groups, 'role', st.person ? null : st.role)}</ul>` : ''}
          <p class="pi-section-title kg-pick-h">People (${o.people.length})</p><ul class="kg-pick-list" data-list="person">${pick(o.people.map(p => p.name), 'person', st.person)}</ul></div></aside>
      <div class="kg-profile" data-kg="profile">${loadingState()}</div>
      <div class="kg-org-more">
        <details class="kg-fold"><summary>Reporting lines (${o.reporting.length}) · group memberships (${o.memberships.length})</summary><table class="pi-table"><thead><tr><th>Role</th><th>Reports to</th><th>Scope</th><th>Status</th></tr></thead><tbody>
          ${o.reporting.map(r => `<tr><td><button type="button" class="pi-link" data-role="${esc(r.from)}">${esc(r.from)}</button></td><td><button type="button" class="pi-link" data-role="${esc(r.to)}">${esc(r.to)}</button></td><td class="pi-small">${esc(r.scope ?? 'not stated')}</td><td>${statusPill(r.status)}</td></tr>`).join('')}
          ${o.memberships.map(m => `<tr><td>${esc(m.role)}</td><td>member of <b>${esc(m.group)}</b></td><td class="pi-small">group membership</td><td>${statusPill(m.status)}${m.established ? '' : ' <span class="pi-small pi-muted">not established</span>'}</td></tr>`).join('')}</tbody></table></details>
        <details class="kg-fold"><summary>Responsibility matrix (${o.raci.length} records)</summary><table class="pi-table"><thead><tr><th>Record</th><th>Responsible</th><th>Accountable / approves</th><th>Consulted</th><th>Informed</th></tr></thead><tbody>
          ${o.raci.map(r => `<tr><td><button type="button" class="pi-link pi-id" data-node="${esc(r.record)}">${esc(r.record)}</button></td>${[r.responsible_for, [...r.accountable_for, ...r.approves], r.consulted_on, r.informed_of].map(xs => `<td>${xs.map(x => `<span class="kg-chip ${x.status}"><button type="button" class="pi-link" data-role="${esc(x.role)}">${esc(x.role)}</button></span>`).join(' ')}</td>`).join('')}</tr>`).join('')}</tbody></table></details>
        <details class="kg-fold"><summary>Contact directory (${o.people.length})</summary><table class="pi-table"><thead><tr><th>Person</th><th>Role</th><th>Team</th><th>Contact</th></tr></thead><tbody>
          ${o.people.map(p => `<tr><td><button type="button" class="pi-link" data-person="${esc(p.name)}">${esc(p.name)}</button>${p.simulated ? ' <span class="pi-tag">simulated</span>' : ''}</td><td>${p.roles.map(r => `${esc(r.role)}${r.status === 'pending_change' ? ' <span class="pi-text-warn">(pending)</span>' : ''}`).join(', ')}</td><td>${esc(p.teams.join(', '))}</td><td class="pi-small">${esc(p.email ?? '—')}</td></tr>`).join('')}</tbody></table></details>
        <details class="kg-fold"><summary>Escalation rules (${o.rules.length}) and governance policies (${o.policies.length})</summary><table class="pi-table"><thead><tr><th>Trigger</th><th>First contact</th><th>Escalation</th><th>When</th></tr></thead><tbody>
          ${o.rules.map(r => `<tr><td>${esc(r.trigger)}</td><td class="pi-small">${esc(r.firstContact)}</td><td class="pi-small">${esc(r.escalation)}</td><td class="pi-small">${esc(r.when ?? '')}</td></tr>`).join('')}</tbody></table>
          ${o.policies.length ? `<ul class="kg-list kg-policies">${o.policies.map(p => `<li><span><b>${esc(p.policy)}</b> requires ${esc(p.requires)} <span class="pi-small pi-muted">· ${esc(p.sources[0]?.document ?? '')}</span></span>${statusPill(p.status)}</li>`).join('')}</ul>` : ''}</details>
      </div></div>`;
    await profile();
  }
  const relList = (xs, empty) => (xs.length ? `<ul class="kg-list">${xs.map(x => `<li><span>${esc(tl(x.type))} <button type="button" class="pi-link" data-node="${esc(x.target)}">${esc(x.target)}</button>${x.attrs?.exchange ? ` <span class="pi-muted">· ${esc(x.attrs.exchange)}</span>` : ''}${x.attrs?.requiredBy ? ` <span class="pi-muted">· by ${esc(x.attrs.requiredBy)}</span>` : ''}</span>${statusPill(x.status)}</li>`).join('')}</ul>` : `<p class="pi-muted pi-small">${empty}</p>`);
  const reportingBlock = rep => {
    const line = (label, xs) => (xs.length ? `<dt>${label}</dt><dd>${xs.map(x => `<button type="button" class="pi-link" data-role="${esc(x.to)}">${esc(x.to)}</button>${x.via ? ` <span class="pi-small pi-muted">(through the group ${esc(x.via)})</span>` : ''} ${statusPill(x.status)}`).join('<br>')}</dd>` : '');
    return `<dl class="pi-dl">${line('Technical', rep.technical)}${line('Coordination', rep.coordination)}${line('Scope not stated', rep.notStated)}
      ${rep.groups.length ? `<dt>Groups</dt><dd>${rep.groups.map(g => `${esc(g.group)} ${statusPill(g.status)}${g.established ? '' : ' <span class="pi-small pi-muted">membership not established</span>'}`).join('<br>')}</dd>` : ''}</dl>
      ${rep.unknown ? `<p class="pi-alert pi-tone-warn kg-unknown">${esc(rep.note)}</p>` : ''}`;
  };
  async function profile() {
    const el = body.querySelector('[data-kg="profile"]');
    if (!el) return;
    if (st.person) {
      const p = st.org.people.find(x => x.name === st.person);
      if (!p) { el.innerHTML = emptyState({ icon: 'info', title: 'Not found' }); return; }
      const roles = await Promise.all(p.roles.map(r => piRequest(`/intel/knowledge/roles/${encodeURIComponent(r.role)}`)));
      el.innerHTML = panel({ title: p.name, iconName: 'home', bodyCls: 'pi-panel-scroll', body: `
        <dl class="pi-dl"><dt>Contact</dt><dd>${esc(p.email ?? 'hidden or not stated')}${p.simulated ? ' <span class="pi-tag">simulated</span>' : ''}</dd><dt>Team</dt><dd>${esc(p.teams.join(', ') || '—')}</dd>
          <dt>Roles</dt><dd>${p.roles.map(r => `<button type="button" class="pi-link" data-role="${esc(r.role)}">${esc(r.role)}</button> ${statusPill(r.status)}`).join('<br>')}</dd></dl>
        ${roles.map(r => `<h4>As ${esc(r.role)}</h4>${relList([...r.responsibilities, ...r.provides], 'No responsibilities documented for this role.')}`).join('')}` });
      return;
    }
    if (!st.role) { el.innerHTML = emptyState({ icon: 'hub', title: 'Choose a role or person' }); return; }
    const r = await piRequest(`/intel/knowledge/roles/${encodeURIComponent(st.role)}`);
    const sec = (title, n, inner, open = true) => `<details class="kg-psec" ${open ? 'open' : ''}><summary>${esc(title)} <span class="pi-muted">(${n})</span></summary>${inner}</details>`;
    el.innerHTML = panel({ title: r.role, iconName: 'home', bodyCls: 'pi-panel-scroll', body: `
      <div class="kg-prof-head"><div><span class="pi-small pi-muted">Person</span><div>${contactText(r.contact)}</div>${r.contact?.note ? `<small class="pi-muted">${esc(r.contact.note)}</small>` : ''}</div>
        <div><span class="pi-small pi-muted">Team</span><div>${esc(r.teams.join(', ') || '—')}</div></div></div>
      ${sec('Reporting', r.reporting.technical.length + r.reporting.coordination.length + r.reporting.notStated.length, reportingBlock(r.reporting))}
      ${sec('Responsibilities', r.responsibilities.length, relList(r.responsibilities, 'None documented.'))}
      ${sec('Information dependencies: provides', r.provides.length, relList(r.provides, 'None documented.'), r.provides.length > 0)}
      ${sec('Information dependencies: receives', r.receives.length, relList(r.receives, 'None documented.'), r.receives.length > 0)}
      ${sec('Escalation', r.escalationFor.length, r.escalationFor.length ? `<ul class="kg-list">${r.escalationFor.map(x => `<li><span>${esc(tl(x.type))}: ${esc(x.trigger)}</span>${statusPill(x.status)}</li>`).join('')}</ul>` : '<p class="pi-muted pi-small">Not named in any escalation rule.</p>', false)}
      ${r.reports.length ? `<p class="pi-small"><span class="pi-muted">Roles reporting to ${esc(r.role)}:</span> ${r.reports.map(x => `<button type="button" class="pi-link" data-role="${esc(x)}">${esc(x)}</button>`).join(', ')}</p>` : ''}` });
  }

  // ---------------------------------------------------------------- dependencies
  async function dependencies() {
    const all = await piRequest('/intel/knowledge/dependencies');
    st.node ??= all.nodes.includes('DI-001') ? 'DI-001' : all.nodes.find(n => !n.startsWith('IFC')) ?? null;
    body.innerHTML = `<div class="kg-deps"><div class="kg-deps-bar"><label class="pi-field kg-pick">Record<input list="kg-nodes" data-kg="node" value="${esc(st.node ?? '')}" placeholder="DEL-025, ACT-105, DI-001…"><datalist id="kg-nodes">${all.nodes.filter(n => !n.startsWith('IFC')).map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
      <div class="kg-legend"><span class="pi-small"><b>Validated</b> (used):</span>${['confirmed', 'documented', 'register'].map(s => `<span class="kg-leg ${s}">${esc(STATUS_PILL[s][1])}</span>`).join('')}
        <span class="pi-small"><b>Suggestions</b> (not used):</span>${['ai_suggested', 'inferred', 'pending_change'].map(s => `<span class="kg-leg ${s}">${esc(STATUS_PILL[s][1])}</span>`).join('')}</div></div>
      <div class="kg-deps-main"><section class="pi-panel kg-graph" data-kg="graph">${loadingState()}</section><aside class="pi-panel kg-resp" data-kg="resp"></aside></div></div>`;
    if (st.node) await graph();
  }
  const recTone = s => (/missing|rejected|not submitted|overdue/i.test(s ?? '') ? 'bad' : /incomplete|pending|submitted|draft|open|at risk/i.test(s ?? '') ? 'warn' : /accepted|approved|complete|closed|delivered|available/i.test(s ?? '') ? 'ok' : 'unk');
  const wrap = (text, n) => { const words = String(text ?? '').split(/\s+/); const lines = ['']; for (const w of words) { if ((lines.at(-1) + ' ' + w).trim().length > n && lines.at(-1)) { if (lines.length === 2) { lines[1] = `${lines[1].slice(0, n - 1)}…`; break; } lines.push(w); } else lines[lines.length - 1] = `${lines.at(-1)} ${w}`.trim(); } return lines; };
  async function graph() {
    const g = await piRequest(`/intel/knowledge/dependencies?node=${encodeURIComponent(st.node)}`);
    st.graph = g;
    const W = 188, H = 80, GX = 38, GY = 16;
    const depthOf = side => { const m = new Map(); for (const e of side.edges) { const n = side === g.upstream ? e.to : e.from; if (!m.has(n) || m.get(n) > e.depth) m.set(n, e.depth); } return m; };
    const up = depthOf(g.upstream), down = depthOf(g.downstream);
    const cols = new Map([[0, [g.start.id]]]);
    for (const [n, d] of up) { if (!cols.has(-d)) cols.set(-d, []); if (!cols.get(-d).includes(n)) cols.get(-d).push(n); }
    for (const [n, d] of down) { if ([...cols.values()].some(c => c.includes(n))) continue; if (!cols.has(d)) cols.set(d, []); cols.get(d).push(n); }
    const keys = [...cols.keys()].sort((a, b) => a - b);
    const pos = new Map();
    const maxRows = Math.max(...[...cols.values()].map(c => c.length));
    const top = 34;
    keys.forEach((k, ci) => cols.get(k).forEach((n, ri) => pos.set(n, { x: 16 + ci * (W + GX), y: top + ri * (H + GY) + ((maxRows - cols.get(k).length) * (H + GY)) / 2, col: k })));
    const info = new Map([g.start, ...g.upstream.nodes, ...g.downstream.nodes].map(n => [n.id, n]));
    const edges = [...g.upstream.edges, ...g.downstream.edges].filter((e, i, a) => pos.has(e.from) && pos.has(e.to) && a.findIndex(x => x.from === e.from && x.to === e.to) === i);
    const width = 32 + keys.length * (W + GX) - GX, height = top + 10 + maxRows * (H + GY);
    const path = (a, b) => { const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2; const mx = (x1 + x2) / 2; return a.x < b.x ? `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}` : `M${a.x},${y1} C${a.x - 50},${y1} ${b.x + W + 50},${y2} ${b.x + W},${y2}`; };
    const colTitle = k => (k === 0 ? 'Focus' : k < 0 ? `Needs · ${-k} up` : `Needed by · ${k} down`);
    // Edges point from the dependency (left) to the dependent (right): "is needed by".
    body.querySelector('[data-kg="graph"]').innerHTML = `<div class="kg-svg-wrap"><svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMin meet" role="img" aria-label="Dependencies of ${esc(g.start.id)}">
      <defs>${['val', 'sug'].map(k => `<marker id="kg-arrow-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="kg-arrow-${k}"/></marker>`).join('')}</defs>
      ${keys.map((k, ci) => `<text x="${16 + ci * (W + GX) + W / 2}" y="18" text-anchor="middle" class="kg-colh">${esc(colTitle(k))}</text>`).join('')}
      ${edges.map((e, i) => { const a = pos.get(e.to), b = pos.get(e.from); const v = VALIDATED.has(e.status); return `<g class="kg-edge ${esc(e.status)} ${v ? 'validated' : 'suggestion'}" data-edge="${i}"><path d="${path(a, b)}" class="kg-hit"/><path d="${path(a, b)}" class="kg-line" marker-end="url(#kg-arrow-${v ? 'val' : 'sug'})"><title>${esc(e.to)} is needed by ${esc(e.from)} · ${esc(STATUS_PILL[e.status]?.[1] ?? e.status)}${v ? '' : ' (suggestion, not used)'}${e.label ? ` · ${esc(e.label)}` : ''}</title></path></g>`; }).join('')}
      ${[...pos].map(([id, p]) => { const n = info.get(id) ?? { id }; const title = wrap(n.title ?? n.kind ?? '', 25); const owner = n.owner ? `${n.owner.role}` : n.exists ? 'Responsible: not established' : 'Not a project record';
        return `<g class="kg-node ${id === g.start.id ? 'start' : ''} ${n.exists === false ? 'missing' : ''} kind-${esc(n.kind ?? '')}" data-goto="${esc(id)}" transform="translate(${p.x},${p.y})">
        <rect width="${W}" height="${H}" rx="8"/><rect width="5" height="${H}" rx="2" class="kg-tone ${recTone(n.status)}"/>
        <text x="14" y="18" class="kg-id">${esc(id.length > 20 ? `${id.slice(0, 19)}…` : id)}${n.status ? `<tspan class="kg-st ${recTone(n.status)}" dx="6">${esc(String(n.status).slice(0, 13))}</tspan>` : ''}</text>
        ${title.map((t, i) => `<text x="14" y="${35 + i * 14}" class="kg-sub">${esc(t)}</text>`).join('')}
        <text x="14" y="${H - 8}" class="kg-owner">${esc(owner.length > 28 ? `${owner.slice(0, 27)}…` : owner)}</text><title>${esc(`${id}${n.title ? ` — ${n.title}` : ''}${n.status ? ` · ${n.status}` : ''}\nResponsible / provides: ${n.owner?.role ?? 'not established'}`)}</title></g>`; }).join('')}
    </svg></div><p class="pi-small pi-muted kg-note">Arrows run from what is needed to what needs it. Solid: validated relationships (used). Dashed: suggestions (shown, not used). Click an arrow for its evidence; click a box to refocus. No delay in days is calculated.</p>`;
    // Fit the graph to the available width (no horizontal scrolling); tall graphs scroll vertically.
    const svg = body.querySelector('.kg-svg-wrap svg');
    const fit = () => { const avail = svg.parentElement.clientWidth - 16; const scale = Math.min(1.2, Math.max(0.6, avail / width)); svg.style.width = `${Math.min(avail, width * scale)}px`; svg.style.height = `${height * scale}px`; };
    fit(); st.fit = fit;
    st.edges = edges;
    const r = g.responsibility;
    body.querySelector('[data-kg="resp"]').innerHTML = r ? `<header class="pi-panel-head"><h2>${esc(g.start.id)}</h2></header><div class="pi-panel-body pi-panel-scroll">
      <p class="pi-small">${esc(r.title ?? '')}${g.start.status ? ` · <b>${esc(g.start.status)}</b>` : ''}</p>
      <dl class="pi-dl kg-resp-dl">${[['Responsible', r.responsible], ['Accountable', [...r.accountable, ...r.approves]], ['Provides', r.providers], ['Receives', r.receivers]].map(([l, xs]) => `<dt>${l}</dt><dd>${xs.length ? xs.map(x => `<div>${esc(x.role)} ${statusPill(x.status)}<br><small>${contactText(x.contact)}</small>${x.requiredBy ? `<br><small class="pi-muted">needed by ${esc(x.requiredBy)}</small>` : ''}</div>`).join('') : '<span class="pi-muted">—</span>'}</dd>`).join('')}
        <dt>Procedure</dt><dd class="pi-small">${r.procedure ? `${esc(r.procedure.trigger)}: first contact ${esc(r.procedure.firstContact)}; escalate to ${esc(r.procedure.escalation)} when ${esc(r.procedure.when)}` : '—'}</dd></dl>
      ${r.conflicts.length ? `<p class="pi-alert pi-tone-bad">Documents disagree: ${r.conflicts.map(c => `${esc(tl(c.type))} — ${c.options.map(o => esc(o.value)).join(' vs ')}`).join('; ')}</p>` : ''}
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-draft="${esc(g.start.id)}">${icon('mail', 15)} Draft information request</button></div></div>` : `<div class="pi-panel-body">${emptyState({ icon: 'info', title: 'Not a project record', text: `${g.start.id} is referenced by documents but is not in this project's records.` })}</div>`;
  }

  // ---------------------------------------------------------------- queue
  async function queue() {
    const q = await piRequest('/intel/knowledge/queue');
    const can = q.canDecide;
    st.queue = q;
    const ev = x => (x.evidence ?? []).slice(0, 2).map(e => `<div class="pi-small pi-muted">${esc(e.document ?? e.file_name)} · ${esc(e.location)}</div>${e.excerpt ? `<blockquote>${esc(e.excerpt)}</blockquote>` : ''}`).join('');
    const relRow = (x, { gate = false } = {}) => `<li class="kg-q"><div class="kg-q-main"><div><b>${esc(x.subject)}</b> ${esc(tl(x.type))} <b>${esc(x.object)}</b> ${statusPill(x.status)} ${x.flags?.map(f => `<span class="pi-tag">${esc(f)}</span>`).join('') ?? ''}</div>${ev(x)}</div>
      ${can ? `<div class="kg-q-act">${gate ? `<select data-gate="${x.relationId}" aria-label="Gate"><option>Advisory</option><option>Mandatory</option></select>` : ''}<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-decide="confirm" data-rel="${x.relationId}">Confirm</button><button type="button" class="pi-btn pi-btn-sm" data-decide="reject" data-rel="${x.relationId}">Reject</button><button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-correct="${x.relationId}" data-type="${esc(x.type)}" data-subject="${esc(x.subject)}" data-object="${esc(x.object)}">Correct…</button></div>` : ''}</li>`;
    const sub = (title, n, inner, note = '') => `<div class="kg-qsub"><h3>${esc(title)} <span class="pi-muted">(${n})</span></h3>${n ? inner : '<p class="pi-muted pi-small kg-empty">Nothing to review.</p>'}${note ? `<p class="pi-small pi-muted kg-empty">${note}</p>` : ''}</div>`;
    const group = (id, title, n, inner, iconName) => `<details class="pi-panel kg-group" data-group="${id}" ${n ? 'open' : ''}><summary class="pi-panel-head"><h2>${icon(iconName, 18)} ${esc(title)}</h2><span class="kg-count ${n ? 'on' : ''}">${n}</span></summary><div class="kg-group-body">${inner}</div></details>`;
    const pack = q.reviewPack;
    const packOpen = pack ? pack.items.filter(i => i.status === 'ai_suggested') : [];
    const packHtml = pack ? `<div class="kg-qsub kg-pack"><h3>${esc(pack.title)} <span class="pi-muted">(${packOpen.length} open of ${pack.items.length})</span></h3><p class="pi-small pi-muted">${esc(pack.basis)}</p>
      <table class="pi-table"><thead><tr><th>${can ? '<input type="checkbox" data-pack-all aria-label="Select all open confirmations">' : ''}</th><th>Relationship and source</th><th>Proposed</th><th>Now</th></tr></thead><tbody>
      ${pack.items.map(i => `<tr class="${i.status === 'ai_suggested' ? '' : 'kg-old'}"><td>${can && i.status === 'ai_suggested' && i.proposed === 'confirm' ? `<input type="checkbox" data-pack="${i.relationId}" aria-label="Select">` : ''}</td>
        <td><b>${esc(i.subject)}</b> ${esc(tl(i.type))} <b>${esc(i.object)}</b>${i.evidence[0] ? `<div class="pi-small pi-muted">${esc(i.evidence[0].document)} · ${esc(i.evidence[0].location)}</div><blockquote>${esc(i.evidence[0].excerpt)}</blockquote>` : ''}</td>
        <td class="pi-small"><b>${esc(i.proposed)}</b>${i.correction ? ` → ${esc([i.correction.subject, tl(i.correction.type ?? i.type), i.correction.object].filter(Boolean).join(' '))}` : ''}<br><span class="pi-muted">${esc(i.reason)}</span></td>
        <td>${statusPill(i.status)}${i.decision ? `<br><small class="pi-muted">${esc(i.decision.action)} · ${esc(fmtTime(i.decision.at))}</small>` : ''}</td></tr>`).join('')}</tbody></table>
      ${can ? `<div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-act="pack-confirm" disabled>Confirm selected after review (0)</button><span class="pi-small pi-muted">Each confirmation is recorded in the audit trail with this batch's id.</span></div>` : ''}</div>` : '';
    const nRel = q.aiSuggested.length + q.inferred.length + q.memberships.length;
    const nConf = q.conflicts.length + q.ambiguous.length;
    const byCat = q.outdated.reduce((a, d) => ({ ...a, [d.category]: [...(a[d.category] ?? []), d] }), {});
    const openAliases = q.aliases.filter(a => a.status === 'proposed');
    const nRec = q.outdated.length;
    body.innerHTML = `${can ? '' : '<p class="pi-alert pi-tone-warn">Read-only: confirming, rejecting or correcting needs project administrator rights (checked by the server).</p>'}
      <div class="kg-qsum">${[['relationships', 'Relationships', nRel], ['conflicts', 'Conflicts', nConf], ['contacts', 'Missing contacts', q.missingContacts.length], ['reconciliation', 'Reconciliation issues', nRec], ['versions', 'Version changes', q.versionChanges.length]]
        .map(([id, l, n]) => `<button type="button" class="kg-qsum-item ${n ? 'on' : ''}" data-jump="${id}"><b>${n}</b><span>${l}</span></button>`).join('')}</div>
      <div class="kg-queue2">
      ${group('relationships', 'Relationships', nRel, `${packHtml}
        ${sub('Unverified engineering dependencies', q.inferred.length, `<ul class="kg-qlist">${q.inferred.map(x => relRow(x, { gate: true })).join('')}</ul>`, 'An engineer confirms whether the dependency holds for this project. A confirmed dependency of an activity becomes a prerequisite with the chosen gate.')}
        ${sub('Group memberships (not established)', q.memberships.length, `<ul class="kg-qlist">${q.memberships.map(x => relRow(x)).join('')}</ul>`, 'Only an established membership lets a role inherit the group\'s reporting line.')}
        ${sub('Other AI-suggested relationships', q.aiSuggested.filter(x => !pack?.items.some(i => i.relationId === x.relationId)).length, `<ul class="kg-qlist">${q.aiSuggested.filter(x => !pack?.items.some(i => i.relationId === x.relationId)).map(x => relRow(x)).join('')}</ul>`)}`, 'insights')}
      ${group('conflicts', 'Conflicts', nConf, `${sub('Conflicting documents', q.conflicts.length, `<ul class="kg-qlist">${q.conflicts.map(c => `<li class="kg-q"><div class="kg-q-main"><div><b>${esc(tl(c.type))}</b> <b>${esc(c.slotName)}</b>: the documents disagree; nothing is assigned until resolved.</div>
          <ul>${c.options.map(o => `<li>${esc(o.value)} <span class="pi-small pi-muted">— ${esc(o.documents.join('; '))}</span>${can ? ` <button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-decide="confirm" data-rel="${o.relationId}">Use this</button>` : ''}</li>`).join('')}</ul></div></li>`).join('')}</ul>`)}
        ${sub('Ambiguous assignments', q.ambiguous.length, `<ul class="pi-list">${q.ambiguous.map(a => `<li><span><b>${esc(a.role)}</b>: ${esc(a.people.join(', '))}</span></li>`).join('')}</ul>`)}`, 'block')}
      ${group('contacts', 'Missing contacts', q.missingContacts.length, `<ul class="pi-list">${q.missingContacts.map(m => `<li><span><button type="button" class="pi-link" data-role="${esc(m.role)}"><b>${esc(m.role)}</b></button> — ${esc(m.note)}</span></li>`).join('')}</ul><p class="pi-small pi-muted kg-empty">No contact is invented: add the person to the contact directory and sync.</p>`, 'mail')}
      ${group('reconciliation', 'Reconciliation issues', nRec, `
        ${sub('Location aliases', q.aliases.length, `<table class="pi-table"><thead><tr><th>Documents say</th><th>Models say</th><th>Deliverables</th><th>Check before validating</th><th>Status</th><th></th></tr></thead><tbody>
          ${q.aliases.map(a => `<tr><td><b>${esc(a.from)}</b></td><td><b>${esc(a.to)}</b><br><small class="pi-muted">${esc(a.storeys.map(s => `${s.model}${s.elevation !== null ? ` ${s.elevation} m` : ''}`).join(' · ') || 'no storey data')}</small></td><td class="pi-small">${esc(a.records.join(', '))}</td><td class="pi-small">${esc(a.check)}</td>
            <td>${pill(a.status === 'validated' ? 'ok' : a.status === 'rejected' ? 'unk' : 'warn', a.status)}${a.decidedBy ? `<br><small class="pi-muted">${esc(a.decidedBy)}</small>` : ''}</td>
            <td>${can && a.status === 'proposed' ? `<button type="button" class="pi-btn pi-btn-sm" data-alias="validate" data-key="${esc(a.key)}">Validate</button> <button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-alias="reject" data-key="${esc(a.key)}">Reject</button>` : ''}</td></tr>`).join('')}</tbody></table>`,
          `${openAliases.length} alias${openAliases.length === 1 ? '' : 'es'} to review. A validated alias settles its floor references; similar names are never assumed to be the same floor.${q.resolvedByAlias.length ? ` ${q.resolvedByAlias.length} floor reference(s) already settled.` : ''}`)}
        ${Object.entries(byCat).map(([cat, ds]) => sub(cat, ds.length, `<table class="pi-table"><thead><tr><th>Record</th><th>Documents say</th><th>Project records</th><th>Proposed correction</th></tr></thead><tbody>
          ${ds.map(d => `<tr><td class="pi-id"><button type="button" class="pi-link" data-node="${esc(d.recordId)}">${esc(d.recordId)}</button></td><td class="pi-small">${esc(d.document)}<br><small class="pi-muted">${esc((d.evidence ?? []).join('; '))}</small></td><td class="pi-small">${esc(d.project)}</td><td class="pi-small">${esc(d.proposal)}</td></tr>`).join('')}</tbody></table>`)).join('')}
        <p class="pi-small pi-muted kg-empty">Proposals only: ACC documents are never changed here, and a document never overrides an actual finding. Proposed corrected documents are exported separately for review.</p>`, 'clipboard')}
      ${group('versions', 'Document version changes', q.versionChanges.length, `<ul class="kg-qlist">${q.versionChanges.map(c => `<li class="kg-q"><div class="kg-q-main"><div><b>${esc(c.fileName)}</b> V${esc(c.from)} → V${esc(c.to)} · ${c.addedRelations.length} added, ${c.removedRelations.length} removed, ${c.changedAttributes.length} changed</div>
          <ul class="kg-change">${c.addedRelations.map(r => `<li class="add">+ ${esc(r.subject)} ${esc(tl(r.type))} ${esc(r.object)}</li>`).join('')}${c.removedRelations.map(r => `<li class="del">− ${esc(r.subject)} ${esc(tl(r.type))} ${esc(r.object)}</li>`).join('')}${c.changedAttributes.map(x => `<li class="chg">~ ${esc(x.subject)} ${esc(tl(x.type))} ${esc(x.object)}: ${esc(x.attr)} ${esc(x.from ?? '—')} → <b>${esc(x.to ?? '—')}</b></li>`).join('')}</ul>
          <details class="kg-fold"><summary>Source evidence</summary>${[...c.addedRelations, ...c.changedAttributes].slice(0, 6).map(x => ev(x)).join('')}</details>
          <p class="pi-small pi-muted">Until reviewed, the earlier version stays in force and readiness is unchanged.</p></div>
          ${can ? `<div class="kg-q-act"><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-version="accept" data-doc="${esc(c.docId)}" data-v="${esc(c.toVersion)}">Accept changes</button><button type="button" class="pi-btn pi-btn-sm" data-version="reject" data-doc="${esc(c.docId)}" data-v="${esc(c.toVersion)}">Keep earlier</button></div>` : ''}</li>`).join('')}</ul>`, 'event')}
      ${group('audit', 'Audit trail', q.audit.length, `<table class="pi-table"><thead><tr><th>When</th><th>Action</th><th>Item</th><th>By</th><th>Note</th></tr></thead><tbody>${q.audit.map(a => `<tr><td class="pi-small">${esc(fmtTime(a.at))}</td><td>${esc(a.action)}${a.detail?.batch ? `<br><small class="pi-muted">${esc(a.detail.batch)}</small>` : ''}</td><td class="pi-small pi-mono">${esc(a.relation_id)}</td><td class="pi-small">${esc(a.by ?? '')}</td><td class="pi-small">${esc(a.note ?? '')}</td></tr>`).join('')}</tbody></table>`, 'history')}
      </div>`;
    for (const d of body.querySelectorAll('.kg-group')) if (d.dataset.group === 'audit') d.open = false;
  }

  async function render() {
    for (const b of host.querySelectorAll('[data-subtab]')) b.setAttribute('aria-selected', String(b.dataset.subtab === st.tab));
    setUrl();
    body.innerHTML = loadingState();
    try { await ({ documents, organisation, dependencies, queue })[st.tab](); } catch (error) { if (!st.disposed) body.innerHTML = errorState(error); }
  }

  const packButton = () => { const b = host.querySelector('[data-act="pack-confirm"]'); if (!b) return; const n = host.querySelectorAll('[data-pack]:checked').length; b.disabled = !n; b.textContent = `Confirm selected after review (${n})`; };
  host.addEventListener('click', async event => {
    const t = event.target.closest('button, [data-goto], g[data-edge]');
    if (!t) return;
    if (t.dataset.subtab) { st.tab = t.dataset.subtab; return render(); }
    if (t.dataset.jump) { const g = host.querySelector(`[data-group="${t.dataset.jump}"]`); if (g) { g.open = true; g.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return; }
    if (t.dataset.person) { st.person = t.dataset.person; st.role = null; if (st.tab !== 'organisation') { st.tab = 'organisation'; return render(); } for (const b of host.querySelectorAll('.kg-pick-item')) b.classList.toggle('active', b.dataset.person === st.person); return profile(); }
    if (t.dataset.role) { st.role = t.dataset.role; st.person = null; setUrl(); if (st.tab !== 'organisation') { st.tab = 'organisation'; return render(); } for (const b of host.querySelectorAll('.kg-pick-item')) b.classList.toggle('active', b.dataset.role === st.role); return profile(); }
    if (t.dataset.node || t.dataset.goto) { const n = t.dataset.node ?? t.dataset.goto; if (n.startsWith('IFC')) return; st.node = n; st.tab = 'dependencies'; return render(); }
    if (t.dataset.edge !== undefined) {
      const e = st.edges[Number(t.dataset.edge)];
      return drawer.open({ title: `${e.from} needs ${e.to}`, subtitle: `${STATUS_PILL[e.status]?.[1] ?? e.status} · ${e.source}${VALIDATED.has(e.status) ? '' : ' · suggestion, not used'}`, body: `<p>${statusPill(e.status)} ${e.label ? esc(e.label) : ''}</p>${e.evidence ? evidenceList(e.evidence) : `<p class="pi-small">From the project's ${esc(e.source)}: ${esc(e.label ?? '')}.</p>`}` });
    }
    if (t.dataset.draft) return openDraftEditor(drawer, t.dataset.draft);
    if (t.dataset.act === 'sync' || t.dataset.act === 'sync-ai') return run(() => piRequest('/intel/knowledge/sync', { method: 'POST', body: { ai: t.dataset.act === 'sync-ai' } }), t);
    if (t.dataset.act === 'save-rules') { let rules; try { rules = JSON.parse(host.querySelector('[data-kg="rules"]').value); } catch { return drawer.open({ title: 'Rules not saved', body: '<p class="pi-alert pi-tone-bad">The rules are not valid JSON.</p>' }); } return run(() => piRequest('/intel/knowledge/classification', { method: 'PUT', body: { rules } }), t); }
    if (t.dataset.act === 'reset-rules') return run(() => piRequest('/intel/knowledge/classification', { method: 'PUT', body: { reset: true } }), t);
    if (t.dataset.act === 'pack-confirm') {
      const ids = [...host.querySelectorAll('[data-pack]:checked')].map(x => x.dataset.pack);
      if (!ids.length || !confirm(`Confirm ${ids.length} relationship(s)? You have read each source excerpt.`)) return;
      return run(() => piRequest('/intel/knowledge/decisions/batch', { method: 'POST', body: { note: `Reviewed batch: ${st.queue.reviewPack.title}`, items: ids.map(relationId => ({ relationId, action: 'confirm', note: st.queue.reviewPack.items.find(i => i.relationId === relationId)?.reason })) } }), t);
    }
    if (t.dataset.reprocess) return run(() => piRequest(`/intel/knowledge/documents/${encodeURIComponent(t.dataset.reprocess)}/reprocess`, { method: 'POST', body: { ai: false } }), t);
    if (t.dataset.alias) {
      const note = t.dataset.alias === 'validate' ? prompt('Basis for validating this alias (e.g. checked against the drawings):', '') : 'Not the same floor';
      if (note === null) return;
      return run(() => piRequest('/intel/knowledge/aliases', { method: 'POST', body: { key: t.dataset.key, action: t.dataset.alias, note } }), t);
    }
    if (t.dataset.decide) {
      const gate = host.querySelector(`[data-gate="${t.dataset.rel}"]`)?.value;
      return run(() => piRequest(`/intel/knowledge/relations/${t.dataset.rel}/decision`, { method: 'POST', body: { action: t.dataset.decide, gate, note: t.dataset.decide === 'confirm' ? 'Confirmed in Validation Queue' : 'Rejected in Validation Queue' } }), t);
    }
    if (t.dataset.correct) {
      const value = prompt(`Correct "${t.dataset.subject} ${tl(t.dataset.type)} ${t.dataset.object}": enter the correct ${t.dataset.type === 'depends_on' ? 'dependency record' : 'role'}`, t.dataset.type === 'depends_on' ? t.dataset.object : t.dataset.subject);
      if (!value) return;
      return run(() => piRequest(`/intel/knowledge/relations/${t.dataset.correct}/decision`, { method: 'POST', body: { action: 'correct', correction: t.dataset.type === 'depends_on' ? { object: value } : { subject: value }, note: 'Corrected in Validation Queue' } }), t);
    }
    if (t.dataset.version) return run(() => piRequest(`/intel/knowledge/versions/${encodeURIComponent(t.dataset.doc)}/decision`, { method: 'POST', body: { action: t.dataset.version, version: t.dataset.v } }), t);
  });
  host.addEventListener('change', event => {
    const t = event.target;
    if (t.dataset.kg === 'node' && t.value) { st.node = t.value.trim(); setUrl(); void graph(); }
    if (t.dataset.packAll !== undefined) { for (const c of host.querySelectorAll('[data-pack]')) c.checked = t.checked; packButton(); }
    if (t.dataset.pack) packButton();
  });
  host.addEventListener('input', event => {
    if (event.target.dataset.kg !== 'find') return;
    const q = event.target.value.toLowerCase();
    for (const li of host.querySelectorAll('.kg-pick-list li')) li.hidden = Boolean(q) && !li.textContent.toLowerCase().includes(q);
  });
  const onResize = () => st.fit?.();
  window.addEventListener('resize', onResize);
  void render();
  return { destroy() { st.disposed = true; window.removeEventListener('resize', onResize); drawer.close(); } };
}
