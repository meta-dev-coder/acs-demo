/**
 * A consolidated parent workspace (src/model/navigation.js HUBS): a title and one tab bar over EXISTING screens.
 *
 * A tab opens an existing entry (Requirement Intelligence on its Rules tab, the Model Findings register, Models &
 * Documents on Documents …) through the shell's `mountEntry`. The child's own tab bar and title are hidden (CSS) so there
 * is one level of tabs. Switching between two tabs of the same screen clicks the child's own (hidden) tab, so nothing is
 * re-fetched; a different screen is mounted afresh. When the child changes its tab itself (opening an activity from the
 * look-ahead), the hub's tab follows.
 */
import { esc, icon } from '../ui/dom.js';
import { ENTRIES, HUBS, hubTabs } from '../model/navigation.js';
import { HUB_TEMPLATES, openGenerateDialog } from '../reports/reportPreview.js';

export function mountHub({ host, app, hubId, sub, mountEntry, paramKeys }) {
  const hub = HUBS[hubId], tabs = hubTabs(hubId, app.role.id);
  const st = { sub: tabs.some(t => t.id === sub) ? sub : tabs[0].id, child: null, entry: null, disposed: false, observer: null };
  // grouped tabs share one primary tab (its first tab opens it) and a compact secondary switcher; their ids are unchanged
  const primary = tabs.filter((t, n) => !t.group || tabs.findIndex(x => x.group === t.group) === n);
  const groupOf = id => tabs.find(t => t.id === id)?.group ?? null;
  const ICONS = { 'Requirements & Rules': 'clipboard', Validation: 'check' };
  host.innerHTML = `<div class="hub hub-${esc(hubId)}"><div class="hub-bar"><h1>${esc(hub.label)}</h1>
    <nav class="hub-tabs" role="tablist" aria-label="${esc(hub.label)}">${primary.map(t => { const e = ENTRIES[t.entry];
      return `<button type="button" role="tab" data-hubtab="${esc(t.id)}" ${t.group ? `data-hubgroup="${esc(t.group)}"` : ''} aria-selected="${t.group ? groupOf(st.sub) === t.group : t.id === st.sub}">${icon(t.group ? ICONS[t.group] ?? e.icon : e.icon, 16)}${esc(t.group ?? t.label ?? e.label)}</button>`; }).join('')}</nav>
    ${HUB_TEMPLATES[hubId] ? `<button type="button" class="pi-btn pi-btn-sm hub-report" data-genreport title="Generate a report from this workspace">${icon('assignment', 15)} Generate report</button>` : ''}</div>
    <div class="hub-sub" data-hubsub hidden></div>
    <div class="hub-child"></div></div>`;
  const childHost = host.querySelector('.hub-child');
  const setUrl = () => { const p = new URLSearchParams(location.search); p.set('sub', st.sub); history.replaceState(null, '', `?${p}`); };
  const mark = () => {
    const g = groupOf(st.sub);
    for (const b of host.querySelectorAll('.hub-tabs [data-hubtab]')) b.setAttribute('aria-selected', String(b.dataset.hubgroup ? b.dataset.hubgroup === g : b.dataset.hubtab === st.sub));
    const sub = host.querySelector('[data-hubsub]');
    sub.hidden = !g;
    sub.innerHTML = g ? `<div class="pi-seg" role="tablist" aria-label="${esc(g)}">${tabs.filter(t => t.group === g).map(t => `<button type="button" role="tab" data-hubtab="${esc(t.id)}" aria-selected="${t.id === st.sub}" aria-pressed="${t.id === st.sub}">${esc(t.label ?? ENTRIES[t.entry].label)}</button>`).join('')}</div>` : '';
  };

  async function open(tabId, { fresh = false } = {}) {
    const tab = tabs.find(t => t.id === tabId) ?? tabs[0];
    const entry = ENTRIES[tab.entry];
    const prev = st.entry;
    st.sub = tab.id; mark();
    // same screen, the child has this tab: switch inside it (no reload, no re-fetch)
    const inner = entry.query.tab && prev && prev.screen === entry.screen && !entry.register && !prev.register ? childHost.querySelector(`[data-subtab="${entry.query.tab}"]`) : null;
    if (inner && !fresh) { st.entry = entry; inner.click(); setUrl(); return; }
    st.observer?.disconnect();
    st.child?.destroy?.(); st.child = null;
    if (!fresh) { const p = new URLSearchParams(location.search); for (const k of paramKeys) p.delete(k); history.replaceState(null, '', `?${p}`); }
    st.entry = entry;
    setUrl();
    childHost.innerHTML = '';
    st.child = await mountEntry(entry, childHost);
    if (st.disposed) { st.child?.destroy?.(); return; }
    watch();
  }
  /** The child switched its own tab (e.g. look-ahead → investigation): follow it. */
  function watch() {
    st.observer = new MutationObserver(() => {
      const t = new URLSearchParams(location.search).get('tab');
      const hit = tabs.find(x => ENTRIES[x.entry].screen === st.entry?.screen && ENTRIES[x.entry].query.tab === t);
      if (hit && hit.id !== st.sub) { st.sub = hit.id; st.entry = ENTRIES[hit.entry]; mark(); setUrl(); }
    });
    st.observer.observe(childHost, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
  }
  host.querySelector('[data-genreport]')?.addEventListener('click', e => { void openGenerateDialog({ anchor: e.currentTarget, hubId, role: app.role.id, visual: window.__piAskVisual ?? null }); });
  const onTab = e => { const b = e.target.closest('[data-hubtab]'); if (!b) return; if (b.dataset.hubgroup && b.dataset.hubgroup === groupOf(st.sub)) return; if (b.dataset.hubtab !== st.sub) void open(b.dataset.hubtab); };
  host.querySelector('.hub-tabs').addEventListener('click', onTab);
  host.querySelector('[data-hubsub]').addEventListener('click', onTab);
  void open(st.sub, { fresh: true });
  return { destroy() { st.disposed = true; st.observer?.disconnect(); st.child?.destroy?.(); }, get sub() { return st.sub; } };
}
