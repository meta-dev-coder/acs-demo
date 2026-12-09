/**
 * Phase 5.4 readiness snapshots: what the EXISTING readiness engine said at a real capture time, kept immutable.
 *
 * A snapshot records the assessment context (assessment date, horizon, scope, rule set), the source data fingerprint
 * and versions (records, models, documents), every activity in the horizon with its status and outstanding
 * prerequisites, delivery states and approved-rule results. It is captured on an explicit "Capture assessment
 * snapshot" action or when a report is generated, never back-dated: the capture time is the wall clock, the assessment
 * date is the engine's. An identical assessment (same fingerprint) is not stored twice. Retention: newest 200 per project.
 *
 * Comparison explains everything that makes two snapshots differ besides status transitions: rule set, horizon,
 * scope, source data and activities entering or leaving the horizon. Without an earlier comparable snapshot it says
 * "No comparable previous assessment is available." and never shows zero change instead.
 */
import { createHash, randomBytes } from 'node:crypto';

export const SNAPSHOT_VERSION = 'pi-snapshot/1';
export const NO_HISTORY = 'No comparable previous assessment is available.';
const RETAIN = 200;
const sha = v => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');
const stripMeta = r => { const { _meta, ...rest } = r; return { ...rest, file: _meta?.fileName ?? null, row: _meta?.row ?? null }; };

export function createSnapshots({ f, now = () => new Date().toISOString() }) {
  function build(ctx, { trigger = 'manual', scope = {}, by = null } = {}) {
    const c = f.context(ctx.project, ctx.url);
    const store = f.store(ctx.project);
    const recs = c.records.filter(r => r.kind !== 'prerequisite' || true).map(stripMeta).sort((a, b) => `${a.kind}|${a.id}`.localeCompare(`${b.kind}|${b.id}`));
    const idx = (() => { try { return f.indexes(ctx.project); } catch { return {}; } })();
    const models = Object.fromEntries(Object.values(idx).map(m => [m.code, { versionId: m.versionId ?? null, versionNumber: m.versionNumber ?? null }]));
    const latest = (() => { try { return f.requirements.latestResults(ctx.project, store); } catch { return []; } })();
    const validation = latest.map(x => ({ rule: x.rule.id, version: x.rule.version, status: x.run?.status ?? 'not run', failed: x.run?.totals?.failed ?? null, stale: x.stale?.length ? x.stale : [] }));
    const delivery = Object.fromEntries((c.delivery ?? []).map(d => [d.id, { state: d.state, progress: d.progress, acceptance: d.acceptance ?? null }]));
    const acts = c.full.activities.filter(a => (!scope.disciplines?.length || scope.disciplines.some(x => String(a.discipline ?? '').toLowerCase().includes(String(x).toLowerCase()))));
    const assessment = { date: c.ctx.assessmentDate, windowStart: c.ctx.windowStart ?? c.ctx.assessmentDate, windowEnd: c.ctx.windowEnd, period: c.ctx.period, mode: c.ctx.mode };
    const fingerprintInput = { recs, rules: [c.rules.id, c.rules.version], assessment, scope, models, validation, delivery };
    const fingerprint = sha(fingerprintInput);
    const prov = recs.reduce((m, r) => { const k = r.recordProvenance ?? 'register'; m[k] = (m[k] ?? 0) + 1; return m; }, {});
    return {
      id: `SNAP-${now().slice(0, 10).replace(/-/g, '')}-${randomBytes(3).toString('hex')}`, version: SNAPSHOT_VERSION, project: ctx.project.id, capturedAt: now(), capturedBy: by, trigger, rights: Boolean(ctx.rights),
      assessmentDate: assessment.date, assessment, scope, rules: { id: c.rules.id, version: c.rules.version }, fingerprint, dataFingerprint: sha(recs),
      sources: { records: recs.length, registers: [...new Set(recs.map(r => r.file).filter(Boolean))], models, inventoryRetrievedAt: (() => { try { return f.inventoryAt(ctx.project); } catch { return null; } })() },
      provenanceMix: prov, summary: c.full.summary, allActivityIds: recs.filter(r => r.kind === 'activity').map(r => r.id),
      activities: acts.map(a => ({ id: a.activityId, name: a.name, status: a.status, plannedStart: a.plannedStart, discipline: a.discipline ?? null, storey: a.storey ?? null,
        prerequisites: a.prerequisites.filter(p => ['blocker', 'risk', 'unknown'].includes(p.classification)).map(p => ({ id: p.refId, kind: p.kind, classification: p.classification, state: p.state ?? null })) })),
      delivery, validation,
      evidence: [`readiness engine, rule set ${c.rules.id} v${c.rules.version}`, ...[...new Set(recs.map(r => r.file).filter(Boolean))].map(fname => `register ${fname}`)],
    };
  }

  function capture(ctx, opts = {}) {
    const snap = build(ctx, opts);
    const store = f.store(ctx.project);
    const same = store.snapshots.byFingerprint(snap.fingerprint);
    if (same) return { snapshot: same, duplicate: true };
    store.snapshots.save(snap);
    store.snapshots.prune(RETAIN);
    return { snapshot: snap, duplicate: false };
  }
  const visible = (ctx, s) => ctx.rights || !s.rights || { ...s, validation: [], restricted: true };
  function list(ctx) {
    return f.store(ctx.project).snapshots.list().map(s => (s.rights && !ctx.rights ? { ...s, validation: [], restrictedHidden: true } : s));
  }
  /** The latest earlier snapshot comparable with `cur` (same rule set and scope; captured before it). */
  function previousOf(ctx, cur) {
    const prior = list(ctx).filter(s => s.id !== cur.id && s.capturedAt < cur.capturedAt);
    const comparable = prior.filter(s => s.rules.id === cur.rules.id && JSON.stringify(s.scope ?? {}) === JSON.stringify(cur.scope ?? {}));
    return { previous: comparable.at(-1) ?? null, incompatible: prior.filter(s => !comparable.includes(s)).length };
  }

  /** prev → cur: explanations first, then transitions. */
  function compare(prev, cur) {
    if (!prev) return { available: false, message: NO_HISTORY };
    const differences = [];
    if (prev.rules.id !== cur.rules.id || prev.rules.version !== cur.rules.version) differences.push(`Readiness rules changed (${prev.rules.id} v${prev.rules.version} → ${cur.rules.id} v${cur.rules.version}): status changes may come from the rules, not the project.`);
    if (prev.assessment.period !== cur.assessment.period) differences.push(`Different horizon (${prev.assessment.period} → ${cur.assessment.period}): activities enter or leave the horizon because of it.`);
    if (JSON.stringify(prev.scope ?? {}) !== JSON.stringify(cur.scope ?? {})) differences.push('Different report scope (filters): only activities in both are compared.');
    if (prev.dataFingerprint !== cur.dataFingerprint) differences.push('The source data changed between the captures.');
    if (prev.assessmentDate !== cur.assessmentDate) differences.push(`Assessment date ${prev.assessmentDate} → ${cur.assessmentDate}.`);
    if (prev.fingerprint === cur.fingerprint) differences.push('The two assessments are identical (same data, rules, date and scope).');
    const p = new Map(prev.activities.map(a => [a.id, a])), c = new Map(cur.activities.map(a => [a.id, a]));
    const tr = { newlyBlocked: [], newlyAtRisk: [], becameReady: [], otherChanges: [], unchanged: 0, leftHorizon: [], removedFromSource: [], enteredHorizon: [], newPrerequisites: [], resolvedPrerequisites: [] };
    for (const [id, a] of c) {
      const b = p.get(id);
      if (!b) { tr.enteredHorizon.push({ id, name: a.name, status: a.status, note: (prev.allActivityIds ?? []).includes(id) ? 'existed before, now in the horizon' : 'not in the earlier source data' }); continue; }
      if (a.status !== b.status) {
        const row = { id, name: a.name, from: b.status, to: a.status };
        (a.status === 'BLOCKED' ? tr.newlyBlocked : a.status === 'AT_RISK' ? tr.newlyAtRisk : a.status === 'PASSES' ? tr.becameReady : tr.otherChanges).push(row);
      } else tr.unchanged += 1;
      const bp = new Set(b.prerequisites.map(x => x.id)), ap = new Set(a.prerequisites.map(x => x.id));
      for (const x of a.prerequisites) if (!bp.has(x.id)) tr.newPrerequisites.push({ activity: id, prerequisite: x.id, kind: x.kind, classification: x.classification });
      for (const x of b.prerequisites) if (!ap.has(x.id)) tr.resolvedPrerequisites.push({ activity: id, prerequisite: x.id, kind: x.kind, was: x.classification, note: 'no longer outstanding in the current assessment' });
    }
    for (const [id, b] of p) if (!c.has(id)) ((cur.allActivityIds ?? []).includes(id) ? tr.leftHorizon : tr.removedFromSource).push({ id, name: b.name, status: b.status });
    const deliveryChanges = Object.entries(cur.delivery ?? {}).filter(([id, d]) => prev.delivery?.[id] && (prev.delivery[id].state !== d.state || prev.delivery[id].progress !== d.progress)).map(([id, d]) => ({ id, from: `${prev.delivery[id].state} (${prev.delivery[id].progress})`, to: `${d.state} (${d.progress})` }));
    const modelChanges = Object.entries(cur.sources.models ?? {}).filter(([code, m]) => prev.sources.models?.[code] && prev.sources.models[code].versionId !== m.versionId).map(([code, m]) => ({ model: code, from: `V${prev.sources.models[code].versionNumber}`, to: `V${m.versionNumber}` }));
    const validationChanges = (cur.validation ?? []).map(v => { const o = (prev.validation ?? []).find(x => x.rule === v.rule); return o && (o.status !== v.status || o.failed !== v.failed || o.version !== v.version) ? { rule: v.rule, from: `${o.status} (${o.failed ?? '—'} failed, v${o.version})`, to: `${v.status} (${v.failed ?? '—'} failed, v${v.version})` } : null; }).filter(Boolean);
    return { available: true, comparable: !differences.some(d => /rules changed|Different report scope/.test(d)), previous: { id: prev.id, capturedAt: prev.capturedAt, assessmentDate: prev.assessmentDate, summary: prev.summary, trigger: prev.trigger }, current: { id: cur.id, capturedAt: cur.capturedAt, assessmentDate: cur.assessmentDate, summary: cur.summary, trigger: cur.trigger },
      differences, transitions: tr, deliveryChanges, modelChanges, validationChanges };
  }
  return { build, capture, list, previousOf, compare, visible };
}
