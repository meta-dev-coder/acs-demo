/**
 * Project Intelligence UI components: one visual language for every screen and for the Phase 3 role dashboards.
 *
 * Most components return HTML strings (escaped) so screens compose them; the drawer and the viewer panel are small
 * controllers. Components format and order what the server computed; none computes readiness or counts.
 */
import { esc, icon, provenanceChip } from './dom.js';
import { STATUS_LABEL } from '../model/rules.js';
import { PROVENANCE_INFO } from '../model/provenance.js';
import { toDay, fromDay } from '../model/readiness.js';

export const day = iso => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
export const dayShort = iso => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
export const pct = (n, total) => (total ? `${(Math.round((n / total) * 1000) / 10).toFixed(1)}%` : '—');
export const STATUS_TONE = Object.freeze({ PASSES: 'ok', AT_RISK: 'warn', BLOCKED: 'bad', INSUFFICIENT_EVIDENCE: 'unk' });
const STATUS_ICON = { PASSES: 'check', AT_RISK: 'warning', BLOCKED: 'block', INSUFFICIENT_EVIDENCE: 'info' };
export const STATUS_COLOR = Object.freeze({ PASSES: '#3a9d55', AT_RISK: '#e3a008', BLOCKED: '#d93a32', INSUFFICIENT_EVIDENCE: '#9aa3ad' });
const CLASS_META = { blocker: ['bad', 'Blocker'], risk: ['warn', 'Risk'], unknown: ['unk', 'Unknown'], passed: ['ok', 'Passed'], not_applicable: ['unk', 'N/A'] };

/** Activity readiness status. */
export const statusPill = (status, { small = false } = {}) =>
  `<span class="pi-status ${STATUS_TONE[status] ?? 'unk'}${small ? ' sm' : ''}">${icon(STATUS_ICON[status] ?? 'info', small ? 13 : 15)}${esc(STATUS_LABEL[status] ?? status)}</span>`;
/** Prerequisite classification. */
export const classPill = c => { const [tone, label] = CLASS_META[c] ?? ['unk', c]; return `<span class="pi-status sm ${tone}">${esc(label)}</span>`; };
/** Any status with an explicit tone (ok · warn · bad · unk · info). */
export const pill = (tone, text, { iconName = null, small = true } = {}) => `<span class="pi-status ${tone}${small ? ' sm' : ''}">${iconName ? icon(iconName, 13) : ''}${esc(text)}</span>`;
/** Where a record came from. */
export const sourceChip = provenance => provenanceChip(provenance ?? 'UNKNOWN', PROVENANCE_INFO[provenance ?? 'UNKNOWN']);
export const dot = tone => `<span class="pi-dot ${tone}"></span>`;

/** KPI cards. `items`: [{ label, value, tone, icon, aside, tip, action }]. */
export function kpiCards(items, { compact = false } = {}) {
  return `<div class="pi-kpis${compact ? ' compact' : ''}" style="--n:${items.length}">${items.map(k => {
    const tag = k.action ? 'button' : 'div';
    return `<${tag} class="pi-kpi ${k.tone ?? ''}"${k.action ? ` type="button" data-kpi="${esc(k.action)}" aria-pressed="${k.pressed ? 'true' : 'false'}"` : ''}>
      <span class="pi-kpi-ic">${icon(k.icon ?? 'info', compact ? 18 : 22)}</span>
      <span class="pi-kpi-main"><span class="pi-kpi-value">${esc(k.value ?? '—')}</span><span class="pi-kpi-label">${esc(k.label)}${k.tip ? ` <i title="${esc(k.tip)}">${icon('info', 14)}</i>` : ''}</span></span>
      ${k.aside ? `<span class="pi-kpi-aside">${esc(k.aside)}</span>` : ''}</${tag}>`;
  }).join('')}</div>`;
}

/** The four readiness KPIs from an assessment summary. */
export function readinessKpis(summary, { compact = false, tip = '', noAside = false } = {}) {
  const s = summary ?? {};
  const aside = k => (summary && !noAside ? pct(s[k], s.activities) : '');
  return kpiCards([
    { label: 'Activities', value: s.activities, icon: 'calendar', tip: tip || 'Activities planned to start in the assessment window.',
      aside: summary && s.INSUFFICIENT_EVIDENCE ? `${s.INSUFFICIENT_EVIDENCE} unknown` : '' },
    { label: 'Checks passed', value: s.PASSES, tone: 'ok', icon: 'check', aside: aside('PASSES') },
    { label: 'At risk', value: s.AT_RISK, tone: 'warn', icon: 'warning', aside: aside('AT_RISK') },
    { label: 'Blocked', value: s.BLOCKED, tone: 'bad', icon: 'block', aside: aside('BLOCKED') },
  ], { compact });
}

/** Horizontal distribution bar with legend. `parts`: [{ value, color, label }]. */
export function distributionBar(parts, { legend = true } = {}) {
  const total = parts.reduce((s, p) => s + (p.value ?? 0), 0);
  return `<div class="pi-readiness-bar" role="img" aria-label="${esc(parts.map(p => `${p.label} ${p.value}`).join(', '))}">${parts.filter(p => p.value).map(p => `<span style="flex:${p.value};background:${p.color}" title="${esc(p.label)}: ${p.value}"></span>`).join('')}</div>
    ${legend ? `<div class="pi-legend">${parts.map(p => `<span><span class="pi-dot" style="background:${p.color}"></span>${esc(p.label)} <b>${p.value ?? 0}</b>${total ? ` <span class="pi-muted">(${pct(p.value ?? 0, total)})</span>` : ''}</span>`).join('')}</div>` : ''}`;
}
export const readinessBar = summary => distributionBar(['PASSES', 'AT_RISK', 'BLOCKED', 'INSUFFICIENT_EVIDENCE']
  .filter(k => k !== 'INSUFFICIENT_EVIDENCE' || summary?.[k]).map(k => ({ value: summary?.[k] ?? 0, color: STATUS_COLOR[k], label: STATUS_LABEL[k] })));

/** Six weekly columns of activities by status (planned start), from the assessment window. Each week is clickable. */
/** Buckets for a window: days up to 14 days, weeks up to 14 weeks, otherwise four-week blocks. */
export function windowBuckets(windowStart, windowEnd) {
  const start = toDay(windowStart), span = toDay(windowEnd) - start + 1;
  const size = span <= 14 ? 1 : span <= 98 ? 7 : 28;
  const unit = size === 1 ? 'D' : size === 7 ? 'W' : 'P';
  return Array.from({ length: Math.ceil(span / size) }, (_, i) => ({ from: start + i * size, to: Math.min(start + span - 1, start + i * size + size - 1), label: `${unit}${i + 1}` }));
}

/** Activities starting in each bucket of the assessment window, stacked by status. Each bar filters the look-ahead. */
export function weeklyTimeline(assessment, { height = 120 } = {}) {
  const start = toDay(assessment.windowStart);
  const weeks = windowBuckets(assessment.windowStart, assessment.windowEnd).map(b => ({ ...b, counts: { PASSES: 0, AT_RISK: 0, BLOCKED: 0, INSUFFICIENT_EVIDENCE: 0 }, total: 0 }));
  for (const a of assessment.activities) {
    const d = toDay(a.plannedStart);
    const w = weeks.find(x => d >= x.from && d <= x.to);
    if (w && d >= start) { w.counts[a.status] += 1; w.total += 1; }
  }
  const max = Math.max(1, ...weeks.map(w => w.total));
  return `<div class="pi-weeks${weeks.length > 8 ? ' dense' : ''}" style="height:${height}px">${weeks.map(w => `<button type="button" class="pi-week" data-week-from="${fromDay(w.from)}" data-week-to="${fromDay(w.to)}" title="${w.total} activities start ${dayShort(fromDay(w.from))} – ${dayShort(fromDay(w.to))}">
      <span class="pi-week-bar" style="height:${Math.max(4, Math.round((w.total / max) * (height - 38)))}px">${['PASSES', 'AT_RISK', 'BLOCKED', 'INSUFFICIENT_EVIDENCE'].map(k => (w.counts[k] ? `<span style="flex:${w.counts[k]};background:${STATUS_COLOR[k]}"></span>` : '')).join('')}</span>
      <span class="pi-week-label"><b>${w.total}</b>${weeks.length > 8 || w.label.startsWith('D') ? '' : `${w.label} · `}${dayShort(fromDay(w.from))}</span></button>`).join('')}</div>`;
}

/** Gantt cell for one activity across the assessment window (used inside the activity table). */
export function ganttCell(activity, assessment) {
  const start = toDay(assessment.windowStart), span = toDay(assessment.windowEnd) - start + 1;
  const s = toDay(activity.plannedStart) - start, f = toDay(activity.plannedFinish ?? activity.plannedStart) - start + 1;
  const left = Math.max(0, (s / span) * 100), width = Math.max(1.2, ((Math.min(span, f) - Math.max(0, s)) / span) * 100);
  return `<td class="pi-gantt-cell"><span class="pi-gantt-bar ${STATUS_TONE[activity.status] ?? 'unk'}${activity.milestone ? ' milestone' : ''}" style="left:${left}%;width:${width}%" title="${esc(activity.activityId)} ${day(activity.plannedStart)} – ${day(activity.plannedFinish)}"></span></td>`;
}
export function ganttHead(assessment) {
  const buckets = windowBuckets(assessment.windowStart, assessment.windowEnd);
  const step = Math.ceil(buckets.length / 7);
  const ticks = buckets.filter((_, i) => i % step === 0);
  return `<th class="pi-gantt-head"><div class="pi-gantt-axis" style="grid-template-columns:repeat(${ticks.length},1fr)">${ticks.map(b => `<span>${dayShort(fromDay(b.from))}</span>`).join('')}</div></th>`;
}

/** The order activities need attention in: blocked by most blockers, then at risk, then insufficient evidence; earliest first. */
export function prioritise(activities) {
  const rank = { BLOCKED: 0, AT_RISK: 1, INSUFFICIENT_EVIDENCE: 2, PASSES: 3 };
  return activities.filter(a => a.status !== 'PASSES').sort((a, b) => rank[a.status] - rank[b.status] || b.directBlockerCount - a.directBlockerCount
    || b.riskCount - a.riskCount || a.plannedStart.localeCompare(b.plannedStart));
}

/** Prioritised actions: the first activity expanded (facts, next action, exposure), the rest as rows. */
export function priorityList(activities, { focusId = null, limit = 6 } = {}) {
  const list = prioritise(activities).slice(0, limit);
  if (!list.length) return emptyState({ icon: 'check', title: 'Nothing needs attention', text: 'Every activity in the look-ahead passes its configured checks.' });
  const focus = list.find(a => a.activityId === focusId) ?? list[0];
  const outstanding = a => (a.status === 'BLOCKED' ? `${a.directBlockerCount} blocker${a.directBlockerCount === 1 ? '' : 's'}` : a.status === 'AT_RISK' ? `${a.riskCount} risk${a.riskCount === 1 ? '' : 's'}` : `${a.unknownCount} unknown`);
  const exposure = (focus.affectedSuccessors ?? []).map(s => `${s.name} (${dayShort(s.plannedStart)})`).join(', ');
  return `<ul class="pi-priority">
    <li><div class="pi-priority-focus">
      <div class="top"><div><div class="id">${esc(focus.activityId)}</div><div class="name pi-ellipsis">${esc(focus.name)}</div></div>${statusPill(focus.status)}</div>
      <div class="pi-facts"><div><span>Planned start</span><b>${day(focus.plannedStart)}</b></div><div><span>Outstanding</span><b class="${focus.status === 'BLOCKED' ? 'pi-text-bad' : 'pi-text-warn'}">${esc(outstanding(focus))}</b></div><div><span>Responsible</span><b title="${esc(focus.responsibleOwner)}">${esc(focus.responsibleOwner ?? '—')}</b></div></div>
      ${focus.requiredAction ? `<p class="pi-next"><b>Next action:</b> ${esc(focus.requiredAction)}</p>` : ''}
      ${exposure ? `<p class="pi-next" style="margin-top:6px"><b>Exposes:</b> ${esc(exposure)}</p>` : ''}
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-primary pi-btn-sm" data-investigate="${esc(focus.activityId)}">Investigate ${icon('arrow', 16)}</button></div>
    </div></li>
    ${list.filter(a => a !== focus).map(a => `<li><button type="button" class="pi-priority-row" data-investigate="${esc(a.activityId)}">
      ${dot(STATUS_TONE[a.status])}<span class="pi-id">${esc(a.activityId)}</span><span class="pi-ellipsis">${esc(a.name)}</span>
      <span class="meta">${esc(outstanding(a))} · ${dayShort(a.plannedStart)}</span></button></li>`).join('')}
  </ul>`;
}

/**
 * Dependency chain: upstream inputs → the prerequisite → the activity → exposed successors.
 * `nodes`: [{ id, title, sub, tone, kind: 'upstream'|'target'|'exposed', action }].
 */
export function dependencyChain(nodes, { note = '' } = {}) {
  return `<div class="pi-chain">${nodes.map((n, i) => `${i ? `<span class="pi-chain-arrow">${icon('arrow', 16)}</span>` : ''}<${n.action ? 'button type="button"' : 'div'} class="pi-node ${n.kind === 'target' ? 'target' : n.kind === 'exposed' ? 'exposed' : ''}"${n.action ? ` data-chain="${esc(n.action)}"` : ''} title="${esc(`${n.title}${n.sub ? ` — ${n.sub}` : ''}`)}">
    ${n.tone ? dot(n.tone) : ''}<b>${esc(n.title)}</b><small>${esc(n.sub ?? '')}</small></${n.action ? 'button' : 'div'}>`).join('')}</div>${note ? `<p class="pi-chain-note">${esc(note)}</p>` : ''}`;
}

/** Empty, loading and error states. */
export const emptyState = ({ icon: iconName = 'info', title, text = '', actions = '' }) =>
  `<div class="pi-state"><div class="pi-state-ic">${icon(iconName, 24)}</div><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${actions ? `<div class="pi-actions">${actions}</div>` : ''}</div>`;
export const loadingState = (text = 'Loading…') => `<div class="pi-state"><div class="pi-spinner"></div><p>${esc(text)}</p></div>`;
export const errorState = error => `<div class="pi-state error"><div class="pi-state-ic">${icon('warning', 24)}</div><h3>Could not load this view</h3><p>${esc(error?.message ?? String(error))}${error?.hint ? ` ${esc(error.hint)}` : ''}</p></div>`;

/** A panel with a title, optional actions, and body. */
export const panel = ({ title, iconName = null, actions = '', body = '', cls = '', bodyCls = '' }) =>
  `<section class="pi-panel ${cls}"><header class="pi-panel-head"><h2>${iconName ? icon(iconName, 18) : ''}${esc(title)}</h2>${actions ? `<div class="pi-panel-actions">${actions}</div>` : ''}</header><div class="pi-panel-body ${bodyCls}">${body}</div></section>`;

/** Sub-tabs (`[[id, label, iconName?]]`). */
export const subtabs = (items, active) => `<nav class="pi-subtabs" role="tablist">${items.map(([id, label, iconName]) => `<button type="button" role="tab" data-subtab="${esc(id)}" aria-selected="${id === active}">${iconName ? icon(iconName, 17) : ''}${esc(label)}</button>`).join('')}</nav>`;

/** Segmented control. `items`: [[id, label, count?]]. */
export const segmented = (items, active, attr = 'data-seg') => `<div class="pi-seg" role="tablist">${items.map(([id, label, count]) => `<button type="button" ${attr}="${esc(id)}" aria-pressed="${id === active}">${esc(label)}${count !== undefined ? `<span>${count}</span>` : ''}</button>`).join('')}</div>`;

/**
 * The contextual detail drawer: one per screen, opened over the content with a scrim; Esc or the scrim closes it.
 */
export function createDrawer(root = document.body) {
  let scrim = null, el = null, onClose = null;
  function close() { scrim?.remove(); el?.remove(); scrim = el = null; document.removeEventListener('keydown', key); onClose?.(); onClose = null; }
  const key = e => { if (e.key === 'Escape') close(); };
  return {
    open({ title, subtitle = '', body, width = 460, onClosed = null }) {
      close();
      onClose = onClosed;
      scrim = document.createElement('div'); scrim.className = 'pi-drawer-scrim'; scrim.onclick = close;
      el = document.createElement('aside'); el.className = 'pi-drawer'; el.style.width = `${width}px`; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', title);
      el.innerHTML = `<header class="pi-drawer-head"><div style="flex:1;min-width:0"><h3>${esc(title)}</h3>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div><button type="button" class="pi-icon-btn" data-drawer-close aria-label="Close">${icon('close')}</button></header><div class="pi-drawer-body">${body}</div>`;
      el.querySelector('[data-drawer-close]').onclick = close;
      root.append(scrim, el);
      document.addEventListener('keydown', key);
      return el;
    },
    close,
    get element() { return el; },
  };
}

/** Evidence drawer body for one prerequisite result of the readiness engine. */
export function evidenceBody(p, activityId) {
  return `<div class="pi-row" style="margin-bottom:12px">${classPill(p.classification)} ${sourceChip(p.provenance)}</div>
    <dl class="pi-dl">
      <dt>Type</dt><dd>${esc(p.kindLabel)}</dd><dt>Release gate</dt><dd>${esc(p.gate)}${p.condition ? ` — ${esc(p.condition)}` : ''}</dd>
      <dt>Result</dt><dd>${esc(p.state)}</dd><dt>Why</dt><dd>${esc(p.why ?? p.explanation)}</dd><dt>Evidence</dt><dd>${esc(p.explanation)}</dd>
      <dt>Owner</dt><dd>${esc(p.owner ?? '—')}</dd><dt>Required by</dt><dd>${day(p.requiredBy)}</dd>
      <dt>Recovery</dt><dd>${p.recoveryDate ? `${day(p.recoveryDate)} (${esc(p.recoverySource)})` : 'None committed'}</dd>
      <dt>Next action</dt><dd>${esc(p.classification === 'passed' ? '—' : p.action ?? '—')}</dd>
    </dl>
    ${p.upstream?.length ? `<h4>Upstream inputs (not counted again)</h4><ul class="pi-list">${p.upstream.map(n => `<li><span>${esc(n.id)} · ${esc(n.title)}</span><span class="pi-small pi-muted">${esc(n.status ?? n.state)}</span></li>`).join('')}</ul>` : ''}
    <h4>Source record</h4>
    <dl class="pi-dl"><dt>Register file</dt><dd>${p.source ? `${esc(p.source.fileName ?? '—')}${p.source.row ? `, row ${p.source.row}` : ''}` : 'No record'}</dd>
      <dt>Imported</dt><dd>${esc(p.source?.importedAt ? new Date(p.source.importedAt).toLocaleString('en-GB') : '—')}</dd><dt>Link</dt><dd>${esc(p.mappingId)} → ${esc(activityId)}</dd></dl>`;
}
