/**
 * The assessment context: WHEN an assessment is taken (as-of date: a chosen scenario date, or "live" = today in the
 * project's own time zone), WHICH activities it covers (a look-ahead period or a custom date range) and HOW the
 * population is narrowed (discipline, level, zone, owner, status).
 *
 * Shared by the server (which resolves and applies it before answering) and the browser (which keeps one context
 * across Overview, Construction Look-ahead, Activity Investigation and Information Delivery). Pure data and functions.
 *
 * Filters narrow the population of activities and the KPIs computed from it. They never remove a prerequisite from
 * an activity that stays in the population: an Electrical activity blocked by an HVAC clash stays blocked when the
 * view is filtered to Electrical, and the dependency is reported as cross-disciplinary.
 */
import { STATUS } from './rules.js';

export const PERIODS = Object.freeze([
  Object.freeze({ id: '7d', label: 'Next 7 days', days: 7 }),
  Object.freeze({ id: '2w', label: 'Next 2 weeks', days: 14 }),
  Object.freeze({ id: '4w', label: 'Next 4 weeks', days: 28 }),
  Object.freeze({ id: '6w', label: 'Next 6 weeks', days: 42 }),
  Object.freeze({ id: '8w', label: 'Next 8 weeks', days: 56 }),
  Object.freeze({ id: '12w', label: 'Next 12 weeks', days: 84 }),
  Object.freeze({ id: 'custom', label: 'Custom dates', days: null }),
]);
export const periodById = id => PERIODS.find(p => p.id === id) ?? null;
/** The period whose length is `days`, or custom. */
export const periodForDays = days => PERIODS.find(p => p.days === days)?.id ?? '6w';

export const MODES = Object.freeze({ scenario: 'Scenario date (a fixed assessment date)', live: 'Current date (the project\'s local date today; ACC data is still the last synced copy)' });
export const FILTER_KEYS = Object.freeze(['discipline', 'level', 'zone', 'owner', 'status']);
export const MAX_WINDOW_DAYS = 366;

export class AssessmentError extends Error {
  constructor(code, message) { super(message); this.code = code; this.status = 400; }
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86_400_000;
const dayNumber = iso => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / DAY;
const isoOf = n => new Date(n * DAY).toISOString().slice(0, 10);
const validIso = v => ISO.test(String(v ?? '')) && isoOf(dayNumber(v)) === v;

/** Today's date in an IANA time zone, as YYYY-MM-DD. */
export function localDate(timeZone = 'UTC', now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    throw new AssessmentError('INVALID_TIMEZONE', `"${timeZone}" is not a time zone.`);
  }
}

/** A context from URL-style parameters (URLSearchParams or a plain object); absent values stay absent. */
export function contextFromParams(params) {
  const get = key => (typeof params?.get === 'function' ? params.get(key) : params?.[key]) || null;
  const filters = {};
  for (const key of FILTER_KEYS) { const v = get(key); if (v) filters[key] = v; }
  return { mode: get('mode'), asOf: get('asOf') ?? get('date'), period: get('period'), start: get('start'), end: get('end'), filters };
}

/** URL parameters for a context (only the values set). */
export function contextToParams(ctx) {
  const p = new URLSearchParams();
  if (ctx.mode) p.set('mode', ctx.mode);
  if (ctx.mode !== 'live' && ctx.asOf) p.set('asOf', ctx.asOf);
  if (ctx.period) p.set('period', ctx.period);
  if (ctx.period === 'custom') { if (ctx.start) p.set('start', ctx.start); if (ctx.end) p.set('end', ctx.end); }
  for (const key of FILTER_KEYS) if (ctx.filters?.[key]) p.set(key, ctx.filters[key]);
  return p;
}

/**
 * The concrete assessment: as-of date and window. `defaults` are the project's (mode, asOf, period, timezone); the
 * request's values win. Live mode ignores any as-of date and uses the project's local date.
 */
export function resolveAssessment(request = {}, defaults = {}, now = new Date()) {
  const timezone = defaults.timezone || 'UTC';
  const mode = request.mode ?? defaults.mode ?? 'scenario';
  if (!MODES[mode]) throw new AssessmentError('INVALID_MODE', `mode must be one of: ${Object.keys(MODES).join(', ')}.`);
  const today = localDate(timezone, now);
  const asOf = mode === 'live' ? today : (request.asOf ?? defaults.asOf ?? today);
  if (!validIso(asOf)) throw new AssessmentError('INVALID_DATE', 'The as-of date must be a real date (YYYY-MM-DD).');
  const periodId = request.period ?? defaults.period ?? '6w';
  const period = periodById(periodId);
  if (!period) throw new AssessmentError('INVALID_PERIOD', `period must be one of: ${PERIODS.map(p => p.id).join(', ')}.`);
  let windowStart, windowEnd;
  if (period.id === 'custom') {
    const start = request.start ?? defaults.start, end = request.end ?? defaults.end;
    if (!validIso(start) || !validIso(end)) throw new AssessmentError('INVALID_RANGE', 'A custom range needs a start and an end date (YYYY-MM-DD).');
    if (dayNumber(end) < dayNumber(start)) throw new AssessmentError('INVALID_RANGE', 'The end date is before the start date.');
    if (dayNumber(end) - dayNumber(start) + 1 > MAX_WINDOW_DAYS) throw new AssessmentError('INVALID_RANGE', `A range can cover at most ${MAX_WINDOW_DAYS} days.`);
    windowStart = start; windowEnd = end;
  } else {
    windowStart = asOf; windowEnd = isoOf(dayNumber(asOf) + period.days - 1);
  }
  const label = period.id === 'custom' ? `Custom ${windowStart} – ${windowEnd}` : period.label;
  return { mode, assessmentDate: asOf, windowStart, windowEnd, period: period.id, periodLabel: label, timezone, localToday: today };
}

const FILTER_FIELD = { discipline: 'discipline', level: 'storey', zone: 'zone', owner: 'responsibleOwner', status: 'status' };
const matches = (activity, filters) => FILTER_KEYS.every(key => !filters?.[key] || activity[FILTER_FIELD[key]] === filters[key]);

/** The values each filter can take in an assessment (from the whole window, so a filter never hides its own options). */
export function facetsOf(activities) {
  const values = key => [...new Set(activities.map(a => a[FILTER_FIELD[key]]).filter(Boolean))].sort();
  return { discipline: values('discipline'), level: values('level'), zone: values('zone'), owner: values('owner'), status: Object.keys(STATUS).filter(s => activities.some(a => a.status === s)) };
}

/**
 * The assessment narrowed to the activities matching the filters: summary recomputed over that population, each
 * activity's full prerequisites kept, and the cross-disciplinary dependencies the population relies on reported.
 */
export function applyFilters(assessment, filters = {}) {
  const active = Object.fromEntries(FILTER_KEYS.filter(k => filters[k]).map(k => [k, filters[k]]));
  const activities = assessment.activities.filter(a => matches(a, active));
  const summary = { activities: activities.length, PASSES: 0, AT_RISK: 0, BLOCKED: 0, INSUFFICIENT_EVIDENCE: 0 };
  for (const a of activities) summary[a.status] += 1;
  const cross = activities.flatMap(a => a.prerequisites.filter(p => p.crossDiscipline && p.classification !== 'not_applicable')
    .map(p => ({ activityId: a.activityId, refId: p.refId, kind: p.kind, disciplines: p.disciplines, classification: p.classification })));
  return {
    ...assessment, activities, summary, filters: active,
    unfilteredSummary: assessment.summary,
    facets: facetsOf(assessment.activities),
    crossDisciplinary: { count: cross.length, outstanding: cross.filter(c => ['blocker', 'risk', 'unknown'].includes(c.classification)).length, links: cross },
  };
}
