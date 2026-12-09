/**
 * The shared assessment context in the browser: one per project, kept across Overview, Construction Look-ahead,
 * Activity Investigation and Information Delivery, and remembered per browser (localStorage, per project).
 *
 * The context is sent to the server with every read (see src/model/assessment.js); the server resolves it against the
 * project's defaults and recalculates everything. Nothing here computes readiness.
 */
import { FILTER_KEYS, MODES, PERIODS, contextToParams } from '../model/assessment.js';
import { STATUS_LABEL } from '../model/rules.js';
import { esc, icon } from './dom.js';
import { day } from './components.js';

const storageKey = projectId => `pi.assessment.${projectId}`;
const FILTER_LABEL = { discipline: 'All disciplines', level: 'All levels', zone: 'All zones', owner: 'All owners', status: 'All statuses' };

/** The context for a project: its saved choice in this browser, else the project's defaults. */
export function createAssessmentContext(project) {
  const defaults = () => ({ mode: project.assessment?.mode ?? 'scenario', asOf: project.assessment?.asOf ?? null, period: project.assessment?.period ?? '6w',
    start: project.assessment?.start ?? null, end: project.assessment?.end ?? null, filters: {} });
  let state = defaults();
  try { const saved = JSON.parse(localStorage.getItem(storageKey(project.id)) ?? 'null'); if (saved && typeof saved === 'object') state = { ...state, ...saved, filters: { ...(saved.filters ?? {}) } }; } catch { /* defaults */ }
  const listeners = new Set();
  const persist = () => { try { localStorage.setItem(storageKey(project.id), JSON.stringify(state)); } catch { /* not remembered */ } };
  const emit = () => { persist(); for (const fn of listeners) fn(state); };
  return {
    project,
    get state() { return state; },
    /** Query string for the API (`?mode=…&period=…`), optionally without some filters. */
    query({ without = [] } = {}) {
      const p = contextToParams({ ...state, filters: Object.fromEntries(Object.entries(state.filters).filter(([k]) => !without.includes(k))) });
      const q = p.toString();
      return q ? `?${q}` : '';
    },
    set(patch) {
      const next = { ...state, ...patch, filters: patch.filters ? { ...patch.filters } : state.filters };
      if (next.period !== 'custom') { next.start = null; next.end = null; }
      state = next; emit();
    },
    setFilter(key, value) { state = { ...state, filters: { ...state.filters, [key]: value || undefined } }; for (const k of Object.keys(state.filters)) if (!state.filters[k]) delete state.filters[k]; emit(); },
    /** Back to the project's defaults (period, date and no filters). */
    reset() { state = defaults(); emit(); },
    isDefault() { const d = defaults(); return state.mode === d.mode && state.period === d.period && (state.mode === 'live' || state.asOf === d.asOf) && !Object.keys(state.filters).length; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

/**
 * The compact assessment toolbar. `filters` chooses which filters it shows; options come from the server's facets.
 * Calls `ctx.set` / `ctx.setFilter`; the owning view re-reads on `ctx.onChange`.
 */
export function mountAssessmentToolbar(host, ctx, { filters = FILTER_KEYS, more = [], reset = true } = {}) {
  host.classList.add('pi-ctxbar');
  let facets = {}, resolved = null;
  function render() {
    const s = ctx.state;
    const live = s.mode === 'live';
    const filterSelect = key => {
      const values = key === 'status' ? (facets.status ?? []) : facets[key] ?? [];
      if (!values.length && !s.filters[key]) return '';
      return `<select data-f="${key}" aria-label="${esc(FILTER_LABEL[key])}" class="${s.filters[key] ? 'set' : ''}"><option value="">${esc(FILTER_LABEL[key])}</option>${values.map(v => `<option value="${esc(v)}" ${s.filters[key] === v ? 'selected' : ''}>${esc(key === 'status' ? STATUS_LABEL[v] ?? v : v)}</option>`).join('')}</select>`;
    };
    host.innerHTML = `
      <div class="pi-ctx-group" role="group" aria-label="Assessment">
        <span class="pi-ctx-label">${icon('calendar', 16)} Assessment</span>
        <div class="pi-seg pi-seg-sm" role="radiogroup" aria-label="Assessment mode">${Object.entries(MODES).map(([id, label]) => `<button type="button" data-ctx-mode="${id}" aria-pressed="${s.mode === id}" title="${esc(label)}">${id === 'live' ? 'Current date' : 'Scenario'}</button>`).join('')}</div>
        ${live ? `<span class="pi-ctx-live" title="Today in the project's time zone (${esc(resolved?.timezone ?? ctx.project.timezone ?? 'UTC')})">${icon('event', 15)} ${esc(day(resolved?.localToday ?? ctx.project.localToday))}</span>`
          : `<label class="pi-ctx-field">As of <input type="date" data-ctx="asOf" value="${esc(s.asOf ?? resolved?.assessmentDate ?? '')}" aria-label="As-of date"></label>`}
        <select data-ctx="period" aria-label="Look-ahead period">${PERIODS.map(p => `<option value="${p.id}" ${s.period === p.id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
        ${s.period === 'custom' ? `<input type="date" data-ctx="start" value="${esc(s.start ?? resolved?.windowStart ?? '')}" aria-label="From"><span class="pi-muted">–</span><input type="date" data-ctx="end" value="${esc(s.end ?? resolved?.windowEnd ?? '')}" aria-label="To">` : ''}
      </div>
      ${filters.length ? `<div class="pi-ctx-group pi-ctx-filters" role="group" aria-label="Filters">${icon('filter', 16)}${filters.map(filterSelect).join('')}${more.some(k => (facets[k] ?? []).length || s.filters[k]) ? `<details class="pi-ctx-more"${more.some(k => s.filters[k]) ? ' open' : ''}><summary class="pi-btn pi-btn-text pi-btn-sm">More filters${more.filter(k => s.filters[k]).length ? ` (${more.filter(k => s.filters[k]).length})` : ''}</summary><span>${more.map(filterSelect).join('')}</span></details>` : ''}</div>` : ''}
      ${reset ? `<button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-ctx-reset ${ctx.isDefault() ? 'disabled' : ''} title="Back to the project's default assessment">Reset</button>` : ''}
      <span class="pi-ctx-msg pi-text-bad" role="status"></span>`;
  }
  const onClick = event => {
    const t = event.target.closest('button');
    if (!t) return;
    if (t.dataset.ctxMode) { if (t.dataset.ctxMode !== ctx.state.mode) ctx.set({ mode: t.dataset.ctxMode, asOf: ctx.state.asOf ?? resolved?.assessmentDate ?? null }); }
    else if (t.dataset.ctxReset !== undefined) ctx.reset();
  };
  const onChange = event => {
    const t = event.target;
    if (t.dataset.f) { ctx.setFilter(t.dataset.f, t.value); return; }
    const key = t.dataset.ctx;
    if (!key) return;
    if (key === 'period') {
      if (t.value === 'custom') ctx.set({ period: 'custom', start: resolved?.windowStart ?? null, end: resolved?.windowEnd ?? null });
      else ctx.set({ period: t.value });
      return;
    }
    if (!t.value) return;
    if (key === 'asOf') ctx.set({ asOf: t.value });
    if (key === 'start' || key === 'end') {
      const next = { start: ctx.state.start ?? resolved?.windowStart, end: ctx.state.end ?? resolved?.windowEnd, [key]: t.value };
      if (next.start && next.end && next.end < next.start) { host.querySelector('.pi-ctx-msg').textContent = 'The end date is before the start date.'; return; }
      ctx.set({ period: 'custom', ...next });
    }
  };
  host.addEventListener('click', onClick);
  host.addEventListener('change', onChange);
  const off = ctx.onChange(render);
  render();
  return {
    /** New facets and the server's resolved context (after each read). */
    update(next) { facets = next.facets ?? facets; resolved = next.context ?? resolved; render(); },
    error(message) { const el = host.querySelector('.pi-ctx-msg'); if (el) el.textContent = message ?? ''; },
    destroy() { off(); host.removeEventListener('click', onClick); host.removeEventListener('change', onChange); },
  };
}

/** "Construction look-ahead · Next 6 weeks · 12 Dec 2026 – 22 Jan 2027" for a resolved context. */
export function windowText(context) {
  if (!context) return 'Construction look-ahead';
  const period = context.period === 'custom' ? 'Custom dates' : PERIODS.find(p => p.id === context.period)?.label ?? '';
  return `Construction look-ahead · ${period} · ${day(context.windowStart)} – ${day(context.windowEnd)}`;
}
export function asOfText(context) {
  if (!context) return 'Assessment date —';
  return context.mode === 'live' ? `Live assessment ${day(context.assessmentDate)} (${context.timezone})` : `Scenario assessment ${day(context.assessmentDate)}`;
}
