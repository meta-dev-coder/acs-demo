/**
 * Ask the Twin (Phase 5.1): the conversational assistant panel of Project Intelligence.
 *
 * ONE conversation, two presentations: a docked contextual panel beside the current screen (resizable, minimisable,
 * closable; the screen stays usable, the 3D viewer resizes) and an expanded workspace over the content area. Both render
 * the same messages; the conversation lives on the server (per project and session), so it survives navigation,
 * closing, expanding and reloading.
 *
 * The panel sends the question with VALIDATABLE screen context (the navigation entry, the selected record ids from the
 * URL state, the viewer's selected element) — the server checks every id against the project. It renders the structured
 * answer and executes only server-validated actions (navigate, show in model, select element, open draft, open ACC
 * document), reporting what actually happened. No model key or tool runs in the browser.
 */
import { PI_API } from '../ui/api.js';
import { esc, icon } from '../ui/dom.js';
import { createDrawer } from '../ui/components.js';
import { openDraftEditor } from '../views/knowledge.js';
import { openCommDraft } from '../reports/commEditor.js';
import { openReportPreview, openReportHistory } from '../reports/reportPreview.js';
import { entryById, entryLabel, HUBS } from '../model/navigation.js';
import { startersFor } from './starters.js';
import { renderComponents, onComponentEvent, resetComponentState } from './components.js';
import { createVisualExecutor } from './visualActions.js';
import './askTwin.css';

const TOOL_LABEL = { search_project: 'Finding the records', get_readiness: 'Reading the readiness assessment', investigate_activity: 'Investigating the activity', get_role_priorities: 'Reading your workspace priorities',
  get_responsibilities: 'Resolving responsibilities', get_coordination_findings: 'Reading coordination findings', get_record_evidence: 'Collecting evidence', prepare_draft: 'Preparing the draft', describe_model_element: 'Reading the model element' };
const TONE = { ok: 'ok', warn: 'warn', bad: 'bad', info: 'info', neutral: 'unk' };
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* not kept */ } } };

export function mountAskTwin({ root, app }) {
  const visual = createVisualExecutor({ app });
  window.__piAskVisual = visual; // read-only handle for browser tests (like window.__piViewer)
  const slot = root.querySelector('.pi-ask-slot');
  const main = root.querySelector('.pi-main');
  slot.removeAttribute('aria-hidden');
  slot.innerHTML = `<button type="button" class="pi-ask-btn" data-ask="toggle" aria-expanded="false" title="Ask the Twin: ask about this project in your own words">${icon('spark', 18)}<span>Ask the Twin</span><i class="pi-ask-dot" hidden></i></button>`;
  const panel = document.createElement('aside');
  panel.className = 'ask';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Ask the Twin');
  panel.innerHTML = `<div class="ask-resize" title="Drag to resize"></div>
    <header class="ask-head"><span class="ask-title">${icon('spark', 18)}<b>Ask the Twin</b></span><span class="ask-ctx" data-ask="ctx"></span>
      <span class="ask-tools"><button type="button" data-ask="reports" title="Reports" aria-label="Reports">${icon('assignment', 18)}</button><button type="button" data-ask="new" title="New conversation" aria-label="New conversation">${icon('add', 18)}</button><button type="button" data-ask="expand" title="Expand" aria-label="Expand">${icon('expand', 18)}</button>
      <button type="button" data-ask="minimize" title="Minimise" aria-label="Minimise">${icon('minimize', 18)}</button><button type="button" data-ask="close" title="Close" aria-label="Close">${icon('close', 18)}</button></span></header>
    <div class="ask-body" data-ask="body"></div>
    <form class="ask-input" data-ask="form"><textarea rows="1" maxlength="2000" placeholder="Ask about this project…" aria-label="Your question"></textarea>
      <button type="submit" class="ask-send" data-ask="send" title="Send" aria-label="Send">${icon('send', 18)}</button><button type="button" class="ask-stop" data-ask="stop" title="Stop" aria-label="Stop" hidden>${icon('stop', 18)}</button></form>
    <div class="ask-foot">Answers come from this project's records and engines. Reports and drafts are generated artifacts; nothing is sent without your confirmation.</div>`;
  main.append(panel);
  const tab = document.createElement('button');
  tab.type = 'button'; tab.className = 'ask-tab'; tab.hidden = true; tab.title = 'Ask the Twin (minimised)';
  tab.innerHTML = `${icon('spark', 18)}<span>Ask the Twin</span>`;
  main.append(tab);
  const body = panel.querySelector('[data-ask="body"]');
  const input = panel.querySelector('textarea');
  const drawer = createDrawer();
  const st = { open: false, minimized: false, expanded: false, conversationId: null, turns: [], busy: null, lastQuestion: null, status: null, width: Number(store.get('pi.ask.width')) || 440, loadedFor: null, lastScreen: null };
  panel.style.setProperty('--ask-w', `${st.width}px`);

  const headers = () => ({ 'content-type': 'application/json', ...(app.project ? { 'x-pi-project': app.project.id } : {}), ...(sessionStorage.getItem('pi.adminKey') ? { 'x-pi-admin-key': sessionStorage.getItem('pi.adminKey') } : {}) });
  const api = (path, init = {}) => fetch(`${PI_API}${path}`, { credentials: 'same-origin', ...init, headers: { ...headers(), ...(init.headers ?? {}) } });

  /** The screen context the server will validate: entry, hub tab, selected record ids, the viewer's selected element. */
  function screenContext() {
    const p = new URLSearchParams(location.search);
    const params = {}; for (const k of ['item', 'activity', 'show', 'node', 'eq', 'rule']) if (p.get(k)) params[k] = p.get(k);
    const sel = window.__piViewer?.selection?.() ?? null;
    return { section: p.get('section'), sub: p.get('sub'), params, element: sel ? { model: sel.code, globalId: sel.globalId } : null };
  }
  function screenLabel() {
    const s = screenContext();
    const e = s.section && (HUBS[s.section] ? { label: HUBS[s.section].label } : entryById(s.section));
    const sel = s.params.activity ?? s.params.item?.replace(/^WI-[a-zA-Z]+-/, '') ?? s.params.show?.split(':')[1] ?? s.params.node ?? null;
    return `${e ? entryLabel(e) : 'This screen'}${sel ? ` · ${sel}` : ''}${s.element ? ` · element ${s.element.globalId.slice(0, 6)}…` : ''}`;
  }
  function requestContext() {
    const a = app.assessment?.state ?? {};
    const p = new URLSearchParams(location.search);
    return { role: app.role.id, discipline: p.get('discipline') ?? store.get(`pi.ws.discipline.${app.role.id}`) ?? null, acting: p.get('acting') ?? null, screen: screenContext(), viewer: visual.state(),
      assessment: { mode: a.mode, asOf: a.asOf, period: a.period, start: a.start, end: a.end }, acc: { state: app.status?.acc?.state ?? null } };
  }
  const renderCtx = () => { panel.querySelector('[data-ask="ctx"]').innerHTML = `<span title="Project">${esc(app.project?.name ?? 'no project')}</span><span title="Role perspective (not a permission)">${esc(app.role.label)}</span><span title="What the assistant sees as your current screen">${esc(screenLabel())}</span>`; };

  // ---------------------------------------------------------------- open / close / expand / minimise
  function setOpen(open) {
    st.open = open; st.minimized = false;
    panel.hidden = !open; tab.hidden = true;
    root.classList.toggle('pi-ask-open', open && !st.expanded);
    slot.querySelector('[data-ask="toggle"]').setAttribute('aria-expanded', String(open));
    if (open) { renderCtx(); st.loading = load(); setTimeout(() => input.focus(), 50); }
    window.dispatchEvent(new Event('resize'));
  }
  function setExpanded(on) {
    st.expanded = on; panel.classList.toggle('ask-expanded', on);
    root.classList.toggle('pi-ask-open', st.open && !on);
    const b = panel.querySelector('[data-ask="expand"]'); b.innerHTML = icon(on ? 'collapse' : 'expand', 18); b.title = on ? 'Back to the screen' : 'Expand'; b.setAttribute('aria-label', b.title);
    window.dispatchEvent(new Event('resize'));
  }
  function minimize() { st.minimized = true; panel.hidden = true; tab.hidden = false; root.classList.remove('pi-ask-open'); window.dispatchEvent(new Event('resize')); }
  tab.onclick = () => setOpen(true);

  // ---------------------------------------------------------------- conversation
  const started = new Set(); // projects whose conversation was started in this page load
  async function load(force = false) {
    const key = app.project?.id ?? '';
    if (!force && st.loadedFor === key) return renderAll();
    st.loadedFor = key;
    try {
      // a page refresh starts a fresh conversation: the earlier one is not restored (navigating inside the app keeps it)
      const fresh = !started.has(key); started.add(key);
      // one after the other: on a first visit each request would otherwise get its own session cookie, and the
      // conversation would belong to a session the next question does not carry
      const status = await api('/intel/ask/status').then(r => r.json());
      const conv = await api(fresh ? '/intel/ask/conversation/new' : '/intel/ask/conversation', fresh ? { method: 'POST', body: '{}' } : undefined).then(r => r.json());
      st.status = status;
      st.conversationId = conv.conversation?.id ?? null;
      st.turns = (conv.conversation?.turns ?? []).map(t => ({ question: t.question, answer: t.answer, hidden: t.hidden, role: t.role }));
    } catch { st.status = { available: false, label: 'the server could not be reached' }; }
    renderAll();
  }
  /** A new conversation; a question asked meanwhile waits for it (so the reset never wipes a pending answer). */
  function newConversation() {
    if (st.busy) st.busy.abort();
    st.turns = []; st.conversationId = null; renderAll(); input.focus();
    st.resetting = api('/intel/ask/conversation/new', { method: 'POST', body: '{}' }).then(x => x.json()).catch(() => null)
      .then(r => { st.conversationId = r?.conversation?.id ?? null; st.resetting = null; });
    return st.resetting;
  }
  function renderAll() {
    renderCtx();
    const dot = slot.querySelector('.pi-ask-dot'); dot.hidden = !st.turns.length;
    if (!st.turns.length) {
      const starters = startersFor(app.role.id, screenContext());
      body.innerHTML = `<div class="ask-empty">${icon('spark', 28)}<h3>Ask about ${esc(app.project?.name ?? 'this project')}</h3>
        <p>In your own words: readiness, blockers, coordination findings, responsibilities, evidence and next actions. The answers come from this project's records and engines.</p>
        ${st.status && !st.status.available ? `<p class="pi-alert pi-tone-warn">Ask the Twin is not available: ${esc(st.status.label)}. The rest of the application works as usual.</p>` : ''}
        <div class="ask-starters">${starters.map(q => `<button type="button" class="ask-chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`;
      return;
    }
    body.innerHTML = st.turns.map((t, i) => turnHtml(t, i)).join('');
    body.scrollTop = body.scrollHeight;
  }
  function turnHtml(t, i) {
    return `<div class="ask-turn" data-turn="${i}"><div class="ask-q">${esc(t.question)}</div>${t.pending ? pendingHtml(t) : t.error ? errorHtml(t) : t.hidden ? `<div class="ask-a ask-hidden">${esc(t.hidden)}</div>` : t.answer ? answerHtml(t.answer, i) : ''}</div>`;
  }
  const pendingHtml = t => `<div class="ask-a ask-pending"><div class="ask-progress"><span class="ask-spin"></span>${esc(t.status ?? 'Thinking')}</div>${(t.tools ?? []).map(x => `<div class="ask-tool ${x.done ? (x.ok ? 'ok' : 'bad') : ''}">${x.done ? (x.ok ? '✓' : '✕') : '…'} ${esc(TOOL_LABEL[x.tool] ?? x.tool)}</div>`).join('')}</div>`;
  const errorHtml = t => `<div class="ask-a ask-error"><b>${t.error.code === 'ABORTED' ? 'Stopped' : 'The answer could not be produced'}</b><p>${esc(t.error.message)}</p>${t.error.retryable !== false || t.error.code === 'ABORTED' ? '<button type="button" class="pi-btn pi-btn-sm" data-ask="retry">Retry</button>' : ''}</div>`;
  function answerHtml(a, i) {
    const pillTone = TONE[a.tone] ?? 'unk';
    const facts = a.facts?.length ? `<dl class="ask-facts">${a.facts.map(f => `<dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd>`).join('')}</dl>` : '';
    const kpis = a.kpis?.length ? `<div class="ask-kpis">${a.kpis.map(k => `<div class="ask-kpi ${TONE[k.tone] ?? ''}"><b>${esc(k.value)}</b><span>${esc(k.label)}</span></div>`).join('')}</div>` : '';
    const items = a.items?.length ? `<ul class="ask-items">${a.items.map(x => `<li class="${x.tone ? `t-${TONE[x.tone]}` : ''}">${x.id ? `<span class="ask-id">${esc(x.id)}</span>` : ''}<span><b>${esc(x.title)}</b>${x.detail ? `<small>${esc(x.detail)}</small>` : ''}</span></li>`).join('')}</ul>` : '';
    const table = a.table?.rows?.length ? `<div class="ask-table-wrap"><table class="ask-table"><thead><tr>${a.table.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${a.table.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
    const choices = a.choices?.length ? `<div class="ask-choices">${a.choices.map(c => `<button type="button" class="ask-choice" data-q="${esc(`I mean ${c.label}${c.id ? ` (${c.id})` : ''}`)}"><b>${esc(c.label)}</b>${c.detail ? `<small>${esc(c.detail)}</small>` : ''}</button>`).join('')}</div>` : '';
    const missing = a.missing ? `<dl class="ask-missing">${[['Known', a.missing.known], ['Missing', a.missing.missing], ['Checked', a.missing.checked], ['Needed', a.missing.needed]].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '';
    const next = a.next_action ? `<div class="ask-next">${icon('sync', 15)}<span>${esc(a.next_action)}</span></div>` : '';
    const actions = a.actions?.length ? `<div class="ask-actions">${a.actions.map((x, k) => `<button type="button" class="pi-btn pi-btn-sm ${k === 0 ? 'pi-btn-primary' : ''}" data-act="${i}:${k}">${icon(x.type === 'open_draft' ? 'mail' : x.type === 'download' ? 'download' : x.type === 'open_report' ? 'assignment' : ['highlight', 'select_element', 'show_elements', 'viewer', 'inspect_element'].includes(x.type) ? 'cube' : x.type === 'open_document' ? 'open' : 'arrow', 14)} ${esc(x.label)}</button>`).join('')}</div>` : '';
    const sources = a.sources?.length ? `<details class="ask-sources"><summary>Sources (${a.sources.length})</summary><ul>${a.sources.map(s => `<li><b>${esc(s.type ?? 'source')}</b> · ${esc(s.source ?? '')}${s.record ? ` · ${esc(s.record)}` : ''}${s.location ? ` · ${esc(s.location)}` : ''}${s.document ? ` · ${esc(s.document)}${s.version ? ` V${esc(s.version)}` : ''}` : ''}</li>`).join('')}</ul></details>` : '';
    // what was checked (the investigation behind the answer) and, for a long list, where the user is in it
    const TOOL_LABEL = { search_project: 'records search', get_readiness: 'readiness', investigate_activity: 'activity investigation', get_role_priorities: 'workspace', get_responsibilities: 'responsibilities', get_coordination_findings: 'coordination findings',
      get_record_evidence: 'record evidence', prepare_draft: 'draft builder', describe_model_element: 'model element', get_requirements: 'requirements', get_validation_results: 'validation results', get_equipment: 'equipment schedules', search_documents: 'documents',
      get_document: 'document', get_information_delivery: 'information delivery', trace_dependencies: 'dependencies', query_model: 'model query', get_versions: 'versions', get_governance: 'governance', get_data_quality: 'data quality' };
    const inv = a.investigation?.tools?.length ? `<p class="ask-investigation">${icon('search', 12)} Checked ${esc(a.investigation.tools.map(t => TOOL_LABEL[t] ?? t.replace(/_/g, ' ')).join(', '))} · ${a.investigation.lookups} lookup${a.investigation.lookups === 1 ? '' : 's'}${a.investigation.failed ? ` (${a.investigation.failed} failed)` : ''}${a.paging && a.paging.pages > 1 ? ` · page ${a.paging.page} of ${a.paging.pages} (${a.paging.total} in total)` : ''}</p>` : '';
    const more = a.paging && a.paging.page < a.paging.pages ? `<button type="button" class="ask-chip" data-q="Show more">Show more (page ${a.paging.page + 1} of ${a.paging.pages})</button>` : '';
    const follow = a.follow_ups?.length || more ? `<div class="ask-follow">${more}${(a.follow_ups ?? []).map(q => `<button type="button" class="ask-chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>` : '';
    return `<div class="ask-a"><div class="ask-head-line"><span class="pi-status sm ${pillTone}">${esc(a.headline)}</span><button type="button" class="ask-copy" data-copy="${i}" title="Copy the answer" aria-label="Copy the answer">${icon('copy', 14)}</button></div>
      ${a.summary ? `<p class="ask-summary">${esc(a.summary)}</p>` : ''}${kpis}${facts}${renderComponents(a.components, i)}${items}${table}${choices}${missing}${next}${actions}<div class="ask-result" data-result="${i}"></div>
      ${inv}${sources}${follow}</div>`; // no information notices (answer mode, partial, warnings) in the answer
  }
  const plain = a => [a.headline, a.summary, ...(a.facts ?? []).map(f => `${f.label}: ${f.value}`), ...(a.items ?? []).map(x => `- ${x.id ? `${x.id} ` : ''}${x.title}${x.detail ? ` — ${x.detail}` : ''}`),
    ...(a.table ? [a.table.columns.join(' | '), ...a.table.rows.map(r => r.join(' | '))] : []), a.next_action ? `Next: ${a.next_action}` : '', ...(a.sources ?? []).map(s => `Source: ${s.type} · ${s.source}${s.record ? ` · ${s.record}` : ''}`)].filter(Boolean).join('\n');

  // ---------------------------------------------------------------- asking (SSE)
  async function ask(question) {
    const q = question.trim();
    if (!q || st.busy) return;
    if (st.resetting) await st.resetting;
    st.lastQuestion = q;
    const turn = { question: q, pending: true, status: 'Understanding the question', tools: [] };
    st.turns.push(turn); renderAll();
    const ctrl = new AbortController(); st.busy = ctrl;
    panel.querySelector('[data-ask="send"]').hidden = true; panel.querySelector('[data-ask="stop"]').hidden = false;
    const update = () => { const el = body.querySelector(`[data-turn="${st.turns.indexOf(turn)}"]`); if (el) el.outerHTML = turnHtml(turn, st.turns.indexOf(turn)); body.scrollTop = body.scrollHeight; };
    try {
      const res = await fetch(`${PI_API}/intel/ask`, { method: 'POST', credentials: 'same-origin', signal: ctrl.signal, headers: { ...headers(), accept: 'text/event-stream' }, body: JSON.stringify({ question: q, conversationId: st.conversationId, context: requestContext() }) });
      if (!res.ok && !/event-stream/.test(res.headers.get('content-type') ?? '')) { const j = await res.json().catch(() => ({})); throw Object.assign(new Error(j.error?.message ?? `HTTP ${res.status}`), { code: j.error?.code ?? 'HTTP', retryable: res.status >= 500 }); }
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let k;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, k); buf = buf.slice(k + 2);
          const data = chunk.split('\n').find(l => l.startsWith('data: '));
          if (!data) continue;
          const ev = JSON.parse(data.slice(6));
          if (ev.type === 'context') st.conversationId = ev.conversationId;
          else if (ev.type === 'status') { turn.status = ev.text; update(); }
          else if (ev.type === 'tool_start') { turn.tools.push({ ref: ev.ref, tool: ev.tool }); update(); }
          else if (ev.type === 'tool_end') { const x = turn.tools.find(y => y.ref === ev.ref); if (x) { x.done = true; x.ok = ev.ok; } update(); }
          else if (ev.type === 'answer') { turn.pending = false; turn.answer = ev.answer; turn.trace = ev.trace; st.conversationId = ev.conversationId; }
          else if (ev.type === 'error') { turn.pending = false; turn.error = { code: ev.code, message: ev.message, retryable: ev.retryable }; }
        }
      }
      if (turn.pending) { turn.pending = false; turn.error = { code: 'INCOMPLETE', message: 'The answer stream ended early.', retryable: true }; }
    } catch (error) {
      turn.pending = false;
      turn.error = ctrl.signal.aborted ? { code: 'ABORTED', message: 'Stopped before the answer was complete.', retryable: true } : { code: error.code ?? 'NETWORK', message: error.message ?? 'The request failed.', retryable: error.retryable ?? true };
    } finally {
      st.busy = null; panel.querySelector('[data-ask="send"]').hidden = false; panel.querySelector('[data-ask="stop"]').hidden = true;
      renderAll();
    }
    // an explicit visual command ("show me", "isolate", "zoom in", "restore"): the server marked its action `auto`
    const autoK = turn.answer?.actions?.findIndex(x => x.auto) ?? -1;
    if (autoK >= 0) void runAction(st.turns.indexOf(turn), autoK);
  }

  // ---------------------------------------------------------------- actions (validated by the server; reported truthfully)
  const report = (i, text, ok = true) => { const el = body.querySelector(`[data-result="${i}"]`); if (el) el.innerHTML = `<p class="ask-done ${ok ? 'ok' : 'bad'}">${esc(text)}</p>`; };
  const waitFor = (fn, ms = 90_000, step = 400) => new Promise(resolve => { const t0 = Date.now(); const tick = () => { const v = fn(); if (v || Date.now() - t0 > ms) resolve(v ?? null); else setTimeout(tick, step); }; tick(); });
  async function runAction(i, k) {
    const a = st.turns[i]?.answer?.actions?.[k];
    if (!a) return;
    if (['show_elements', 'viewer', 'inspect_element'].includes(a.type)) {
      if (st.expanded) setExpanded(false);
      report(i, a.type === 'viewer' ? `${a.label}…` : 'Showing it on the model…');
      const r = await visual.run(a);
      if (r.stale) return undefined; // a newer action replaced this one
      a.result = r; // kept with the answer: what the viewer actually did
      const sel = body.querySelector(`[data-turn="${i}"] [data-sel-result]`);
      if (sel && r.viewer && a.type === 'show_elements') sel.textContent = r.ok ? `${r.viewer.highlighted.toLocaleString()} highlighted (viewer confirmed)` : 'not shown';
      return report(i, r.text, r.ok);
    }
    if (st.expanded && ['highlight', 'select_element', 'navigate'].includes(a.type)) setExpanded(false);
    if (a.type === 'navigate') {
      app.go(a.section, a.query ?? {});
      await new Promise(r => setTimeout(r, 300));
      const s = new URLSearchParams(location.search).get('section');
      return report(i, s && s !== 'workspace' || a.section === 'workspace' ? `Opened ${entryLabel(HUBS[s] ? { label: HUBS[s].label } : entryById(s)) || a.label}.` : `Could not open ${a.label}.`, Boolean(s));
    }
    if (a.type === 'highlight') {
      report(i, `Opening ${a.id} in the model…`);
      app.go('models', { tab: 'model', show: `${a.kind}:${a.id}` });
      const banner = await waitFor(() => { const b = document.querySelector('.pi-vbanner:not([hidden])'); return b && b.textContent.includes(a.id) ? b : null; });
      if (!banner) return report(i, `${a.id} could not be shown: the model did not load in time.`, false);
      if (/required|no elements|not/i.test(banner.className + banner.textContent) && !/confirmed|element/i.test(banner.textContent)) return report(i, `${a.id}: ${banner.textContent.trim()}`, false);
      const n = window.__piViewer?.highlightCount?.() ?? 0;
      report(i, n ? `Highlighted ${n} confirmed element${n === 1 ? '' : 's'} of ${a.id} and framed them in the model.` : `${a.id}: the model loaded but none of its confirmed elements has geometry.`, n > 0);
      if (n) body.querySelector(`[data-result="${i}"]`)?.insertAdjacentHTML('beforeend', '<button type="button" class="pi-btn pi-btn-sm" data-reset>Reset highlight</button>');
      return undefined;
    }
    if (a.type === 'select_element') {
      if (!window.__piViewer) { app.go('models', { tab: 'model' }); await waitFor(() => window.__piViewer && document.querySelector('.pi-vstatus[hidden]')); }
      const v = window.__piViewer;
      if (!v) return report(i, 'The model viewer is not available.', false);
      await v.select(a.model, a.globalId); v.zoomToSelected();
      const sel = v.selection?.();
      return report(i, sel?.globalId === a.globalId ? `Selected and framed the element in ${a.model}.` : 'The element could not be selected.', sel?.globalId === a.globalId);
    }
    if (a.type === 'open_draft') {
      if (a.draftId) { await openCommDraft(drawer, a.draftId); return report(i, 'Draft opened in the editor: nothing is sent until you confirm it.'); }
      await openDraftEditor(drawer, a.recordId, a.activityId ?? null, a.draftType); return report(i, 'Draft opened in the editor: nothing is sent until you confirm it.');
    }
    if (a.type === 'open_report') { if (st.expanded) setExpanded(false); await openReportPreview(a.reportId, { revision: a.revision ?? null, visual }); return report(i, `Opened ${a.reportId} revision ${a.revision ?? 'latest'}.`); }
    if (a.type === 'download') { if (!/^\/api\/project-intelligence\/intel\/reports\/files\/F-[0-9a-f]{24}\?/.test(a.url ?? '')) return report(i, 'Not a report file of this project.', false); const l = document.createElement('a'); l.href = a.url; l.download = a.fileName ?? ''; document.body.append(l); l.click(); l.remove(); return report(i, `Downloading ${a.fileName ?? 'the file'}.`); }
    if (a.type === 'open_document') { if (/^https:\/\//.test(a.url ?? '')) { window.open(a.url, '_blank', 'noopener'); return report(i, 'Opened the document in ACC (new tab).'); } return report(i, 'No document link is available.', false); }
    return report(i, 'This action is not supported.', false);
  }
  /** Removes a highlight made from an answer (only when the viewer has one). */
  function resetHighlight() { const v = window.__piViewer; if (v?.highlightCount?.()) { v.setHighlight(null); return true; } return false; }

  // ---------------------------------------------------------------- events
  slot.addEventListener('click', e => { if (e.target.closest('[data-ask="toggle"]')) setOpen(!st.open || st.minimized); });
  // interactive components: sorting, filtering, paging, chart categories, element focus, record and graph navigation
  const compEvent = async (e, type) => {
    const host = e.target.closest('.ask-comps'); if (!host) return false;
    const turnEl = e.target.closest('[data-turn]'); const i = Number(turnEl?.dataset.turn);
    const comps = st.turns[i]?.answer?.components; if (!comps) return false;
    const res = onComponentEvent(e.target, comps, i, type);
    if (!res) return false;
    if (res.rerender) {
      const ans = turnEl.querySelector('.ask-comps'); const html = renderComponents(comps, i);
      const tmp = document.createElement('div'); tmp.innerHTML = html; ans.replaceWith(tmp.firstElementChild);
      if (res.refocus) { const inp = turnEl.querySelector(`[data-cmp="${res.refocus}"][data-tq]`); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } }
      return true;
    }
    if (res.focus) {
      if (!res.focus.geo) { report(i, 'This element has IFC metadata but no geometry: it cannot be shown on the model.', false); return true; }
      const a = { type: 'show_elements', project: app.project?.id, label: 'Focus element', layers: [{ key: 'selected', label: 'Focused element', color: '#00b8d9', byCode: { [res.focus.model]: [res.focus.globalId] } }], versions: {}, focus: 'fly', total: 1, sent: 1 };
      if (st.expanded) setExpanded(false);
      const r = await visual.run(a); if (!r.stale) report(i, r.text, r.ok); return true;
    }
    if (res.record) {
      const T = { activity: ['investigation', { activity: res.record.id }], issue: ['coordination-findings', { item: `WI-issue-${res.record.id}` }], auditFinding: ['model-quality', { item: `WI-auditFinding-${res.record.id}` }], deliverable: ['midp', {}], review: ['submissions', { item: `WI-review-${res.record.id}` }],
        designInput: ['knowledge-dependencies', { node: res.record.id }], procurement: ['issues', { item: `WI-procurement-${res.record.id}` }], requirement: ['requirements', {}], rule: ['rules', {}], equipment: ['equipment', {}] }[res.record.kind];
      if (!T) return true;
      if (st.expanded) setExpanded(false);
      app.go(T[0], T[1]); report(i, `Opened ${res.record.id}.`); return true;
    }
    return true;
  };
  panel.addEventListener('input', e => { void compEvent(e, 'input'); });
  panel.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.ask-comps [data-cmp]') && !e.target.matches('input')) { e.preventDefault(); void compEvent(e, 'key'); } });
  panel.addEventListener('click', async e => {
    if (await compEvent(e, 'click')) return;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.ask === 'close') return setOpen(false);
    if (b.dataset.ask === 'minimize') return minimize();
    if (b.dataset.ask === 'expand') return setExpanded(!st.expanded);
    if (b.dataset.ask === 'new') return newConversation();
    if (b.dataset.ask === 'reports') return openReportHistory(drawer, { visual });
    if (b.dataset.rpOpen) { if (st.expanded) setExpanded(false); return openReportPreview(b.dataset.rpOpen, { revision: Number(b.dataset.rpRev) || null, visual }); }
    if (b.dataset.rpExport) return ask('Export it as PDF, Excel and Word');
    if (b.dataset.rpDraft) { b.disabled = true; try { const r = await fetch(`${PI_API}/intel/comms`, { method: 'POST', credentials: 'same-origin', headers: headers(), body: JSON.stringify({ type: 'report_distribution', reportId: b.dataset.rpDraft, revision: Number(b.dataset.rpRev) || undefined }) }); const j = await r.json(); if (!r.ok) throw new Error(j?.error?.message ?? 'The draft could not be prepared.'); await openCommDraft(drawer, j.draft.id, { draft: j.draft }); } catch (error) { b.closest('.ask-a')?.querySelector('.ask-result')?.insertAdjacentHTML('beforeend', `<p class="ask-done bad">${esc(error.message)}</p>`); } finally { b.disabled = false; } return undefined; }
    if (b.dataset.cdOpen) return openCommDraft(drawer, b.dataset.cdOpen);
    if (b.dataset.ask === 'stop') return st.busy?.abort();
    if (b.dataset.ask === 'retry') { const last = st.turns.at(-1); if (last?.error) st.turns.pop(); return ask(last?.question ?? st.lastQuestion ?? ''); }
    if (b.dataset.q) return ask(b.dataset.q);
    if (b.dataset.copy) { const a = st.turns[Number(b.dataset.copy)]?.answer; if (a) { await navigator.clipboard?.writeText(plain(a)).catch(() => {}); b.classList.add('copied'); setTimeout(() => b.classList.remove('copied'), 1200); } return; }
    if (b.dataset.act) { const [i, k] = b.dataset.act.split(':').map(Number); return runAction(i, k); }
    if (b.dataset.reset !== undefined) { const ok = resetHighlight(); b.closest('.ask-result')?.insertAdjacentHTML('beforeend', `<p class="ask-done ${ok ? 'ok' : 'bad'}">${ok ? 'Highlight removed.' : 'Nothing is highlighted.'}</p>`); }
  });
  panel.querySelector('[data-ask="form"]').addEventListener('submit', e => { e.preventDefault(); const q = input.value; input.value = ''; input.style.height = ''; void ask(q); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); panel.querySelector('[data-ask="form"]').requestSubmit(); } });
  input.addEventListener('input', () => { input.style.height = ''; input.style.height = `${Math.min(140, input.scrollHeight)}px`; });
  // resize (docked)
  panel.querySelector('.ask-resize').addEventListener('pointerdown', e => {
    if (st.expanded) return;
    const x0 = e.clientX, w0 = st.width;
    const move = ev => { st.width = Math.max(340, Math.min(760, w0 + (x0 - ev.clientX))); panel.style.setProperty('--ask-w', `${st.width}px`); };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); store.set('pi.ask.width', String(st.width)); window.dispatchEvent(new Event('resize')); };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
  });
  // keep the context indicator current while the user moves around
  const refreshCtx = () => { if (st.open) { renderCtx(); if (!st.turns.length) renderAll(); } };
  window.addEventListener('pi:navigate', refreshCtx);
  setInterval(() => { const s = location.search; if (s !== st.lastScreen) { st.lastScreen = s; refreshCtx(); } }, 800);

  const handle = {
    open: () => setOpen(true), close: () => setOpen(false), expand: setExpanded, minimize,
    /** A question from elsewhere (an investigation): after the panel has loaded its conversation, so the turn is not replaced. */
    ask: async q => { if (!st.open || st.minimized) setOpen(true); await st.loading; return ask(q); },
    /** The project changed: load that project's conversation (never another project's). */
    projectChanged: () => { visual.reset(); resetComponentState(); st.loadedFor = null; if (st.open) void load(true); },
    visual,
    roleChanged: () => refreshCtx(),
    get state() { return { ...st, busy: Boolean(st.busy) }; },
  };
  window.__piAsk = { turns: () => st.turns.map(t => ({ question: t.question, answer: t.answer ?? null, error: t.error ?? null, trace: t.trace ?? null })), busy: () => Boolean(st.busy) }; // read-only, for evaluation
  return handle;
}
