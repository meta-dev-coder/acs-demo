/**
 * The snapshot of an electrical analysis report: the analysis exactly as the twin calculated it in Ask the Twin
 * (src/ifcSpatial/electrical/loadAnalysis.js; the same object its card is drawn from), frozen with the report.
 * No document reading, no recalculation: the PDF, the register and the email are drawn from these sections, so
 * they agree with the card the user saw.
 *
 * The analysis comes from the page: it is bounded (size, depth, list and string lengths) and only plain data is
 * kept. Its figures are labelled as modeled (IFC model values and the twin's calculation), never measured.
 */
import { fmtPower } from '../../../src/ifcSpatial/electrical/loadAnalysis.js';

export const ANALYSIS_KINDS = Object.freeze(['TRANSFORMER_CAPACITY', 'OVERLOAD_SIMULATION', 'LOAD_TRANSFER_ANALYSIS', 'LOAD_TRANSFER_DIRECTION', 'BACKUP_SUPPLY_ANALYSIS', 'LOAD_TRANSFER_SIMULATION', 'ELECTRICAL_SCENARIO_COMPARISON']);
const TITLE = {
  TRANSFORMER_CAPACITY: 'Transformer Capacity Assessment', OVERLOAD_SIMULATION: 'Overload Scenario Assessment', LOAD_TRANSFER_ANALYSIS: 'Load Transfer Analysis',
  LOAD_TRANSFER_DIRECTION: 'Load Transfer Analysis', BACKUP_SUPPLY_ANALYSIS: 'Backup Supply Assessment', LOAD_TRANSFER_SIMULATION: 'Load Transfer Simulation', ELECTRICAL_SCENARIO_COMPARISON: 'Transfer Options Comparison',
};
const SCENARIO = { BOTH_OPERATIONAL: 'Both transformers operational (preventive transfer)', PLANNED_OUTAGE: 'Planned outage of the source', FAILURE: 'Failure of the source (emergency restoration)' };
const STATUS = { WITHIN_MODELED_LIMITS: 'Within modeled limits', OVERLOAD: 'Overload', CAPACITY_UNVERIFIED: 'Capacity unverified', ENGINEERING_VALIDATION_REQUIRED: 'Engineering validation required', NO_VALID_ROUTE: 'No valid route' };
const KIND = { model: 'IFC model', derived: 'Calculated', user: 'User input (hypothetical)', documented: 'Document', simulated: 'Simulated', unavailable: 'Not available' };

/** Plain data only, bounded: strings ≤ 400 chars, lists ≤ 300 items, depth ≤ 9. Throws when it is not an object. */
export function cleanAnalysis(x, depth = 0) {
  if (depth > 9) return null;
  if (x === null || typeof x === 'boolean') return x;
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  if (typeof x === 'string') return x.slice(0, 400);
  if (Array.isArray(x)) return x.slice(0, 300).map(v => cleanAnalysis(v, depth + 1));
  if (typeof x === 'object') return Object.fromEntries(Object.entries(x).slice(0, 80).filter(([k]) => /^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k)).map(([k, v]) => [k, cleanAnalysis(v, depth + 1)]));
  return null;
}

const W = w => (Number.isFinite(w) ? fmtPower(w) : '—');
const pct = x => (Number.isFinite(x) ? `${Math.round(x * 10) / 10}%` : '—');
const kv = (label, value, kind = null) => [label, value ?? '—', KIND[kind] ?? kind ?? ''];
const routesTable = (title, routes = []) => ({ title, kind: 'table', columns: ['Route', 'Receiving', 'Consumers', 'Demand moved', 'Receiving after', 'Assessment', 'Blockers'],
  rows: routes.map(r => [r.routeId, r.receiver ?? '—', String(r.consumerCount ?? r.consumers?.length ?? 0), r.demand?.text ?? W(r.demand?.value), pct(r.receiving?.afterPct), STATUS[r.status] ?? r.status,
    (r.flags ?? []).map(f => f.text).join(' ') || '—']) });

/** The report's sections for one analysis: key figures, tables, lists. Each figure keeps its source. */
export function analysisSections(r) {
  const s = [];
  switch (r.kind) {
    case 'TRANSFORMER_CAPACITY': {
      s.push({ title: 'Key figures', kind: 'kv', rows: [
        kv('Rated apparent power', r.rated?.text, r.rated?.kind), kv('Recorded active-power capacity', r.recordedCapacity?.text, r.recordedCapacity?.kind),
        kv('Voltages', [r.voltages?.primary?.text, r.voltages?.secondary?.text].filter(Boolean).join(' / ') || null, 'model'),
        kv('Model-recorded demand', `${r.demand?.text ?? '—'} (${r.demand?.consumers ?? 0} consumers, ${r.demand?.withDemand ?? 0} with demand)`, 'model'),
        kv('Utilisation of the recorded capacity', r.utilisation?.active ? pct(r.utilisation.active.pct) : null, 'derived'),
        kv('Headroom', r.headroom?.text, 'derived'), kv('Measured loading', 'Not available (no live measurement)', 'unavailable'),
        ...(r.utilisation?.apparent?.kind === 'user' ? [kv(`Apparent utilisation at PF ${r.utilisation.apparent.pf}`, pct(r.utilisation.apparent.pct), 'user')] : []),
        ...(r.utilisation?.apparent?.points ?? []).map(p => kv(`Apparent utilisation at an assumed PF ${p.pf}`, pct(p.pct), 'Assumption (sensitivity)')),
      ] });
      s.push({ title: 'Demand by equipment type', kind: 'table', columns: ['Type', 'Model-recorded demand'], rows: Object.entries(r.demand?.byType ?? {}).map(([t, w]) => [t.toLowerCase().replace(/_/g, ' '), W(w)]) });
      s.push({ title: 'Connected consumers', kind: 'list', items: [`${(r.demand?.ids ?? []).join(', ') || 'None'}`, ...(r.demand?.alreadyWithoutPower?.length ? [`Already without power, not counted: ${r.demand.alreadyWithoutPower.join(', ')}`] : [])] });
      s.push({ title: 'Notes', kind: 'list', items: r.notes ?? [] });
      break;
    }
    case 'OVERLOAD_SIMULATION': {
      const v = r.vsRating, l = r.vsLimit;
      s.push({ title: 'Scenario', kind: 'kv', rows: [kv('Hypothetical load', r.scenarioLoad?.text, 'user'), kv('As apparent power', r.loadVA?.text ?? r.loadVA?.why, r.loadVA?.kind), kv('Rated apparent power', r.rated?.text, r.rated?.kind),
        ...(v ? [kv('Utilisation of the rating', pct(v.pct), 'derived'), kv(v.status === 'EXCEEDED' ? 'Excess above the rating' : 'Margin to the rating', v.status === 'EXCEEDED' ? v.excessText : v.marginText, 'derived'),
          kv('Assessment', v.status === 'EXCEEDED' ? 'Nameplate rating exceeded' : v.status === 'AT_LIMIT' ? 'At the nameplate rating' : 'Within the nameplate rating', 'derived')] : []),
        ...(l ? [kv(`Documented operating limit (${l.source ?? 'document'})`, `${l.capacityText}: ${l.status === 'EXCEEDED' ? `exceeded by ${l.excessText}` : `margin ${l.marginText}`}`, 'documented')] : []),
        ...(r.vsRecordedCapacity ? [kv('Against the recorded kW capacity', pct(r.vsRecordedCapacity.pct), 'derived')] : []),
        ...(r.modelledDemand ? [kv('Model-recorded demand today (reference)', r.modelledDemand.text, 'model')] : [])] });
      if (r.risks?.length) s.push({ title: 'Risks above the rating', kind: 'list', items: r.risks });
      s.push({ title: 'Notes', kind: 'list', items: r.notes ?? [] });
      break;
    }
    case 'LOAD_TRANSFER_ANALYSIS': case 'LOAD_TRANSFER_DIRECTION': {
      const dirs = r.kind === 'LOAD_TRANSFER_ANALYSIS' ? r.directions ?? [] : [r];
      if (r.kind === 'LOAD_TRANSFER_ANALYSIS') s.push({ title: 'Findings', kind: 'kv', rows: [kv('Transfer connectivity', r.connectivity ? 'Exists' : 'None', 'model'),
        kv('Capacity feasibility', r.feasibilityEstablished ? 'Within modeled limits on some routes' : 'Not established', 'derived'),
        kv('Operational restrictions', (r.restrictions ?? []).map(x => `${x.id}: ${x.status?.status}`).join(', ') || 'None reported', 'model'),
        kv('Engineering validation', r.validationRequired ? 'Required' : 'Not flagged', 'derived')] });
      for (const d of dirs) {
        s.push({ title: `Source ${d.from}`, kind: 'kv', rows: [kv('Model-recorded demand on the source', W(d.source?.loadW), 'model'), kv('Recorded capacity', W(d.source?.capacityW), 'model'),
          kv('Already without power before the transfer', (d.alreadyWithoutPower ?? []).join(', ') || 'None', 'model')] });
        s.push(routesTable(`Transfer routes ${d.from} → ${d.to ?? 'other sources'}`, d.routes));
      }
      s.push({ title: 'Not verified by the model', kind: 'list', items: [...(r.unverified ?? dirs[0]?.unverified ?? []), ...dirs.flatMap(d => d.notes ?? [])].filter((x, i, a) => a.indexOf(x) === i) });
      break;
    }
    case 'BACKUP_SUPPLY_ANALYSIS': {
      const p = r.preventive ?? {}, e = r.emergency ?? {}, g = e.segments ?? {};
      s.push({ title: 'Strategy A: prevent overload (the source stays in service)', kind: 'kv', rows: [kv('Receiving sources', (p.receivers ?? []).join(', ') || 'None', 'model'),
        kv('Routes within modeled capacity', (p.withinLimits ?? []).join(', ') || 'None', 'derived'), kv('Blockers', (p.blockers ?? []).join(', ') || 'None', 'derived')] });
      s.push(routesTable('Strategy A routes', p.routes));
      s.push({ title: 'Strategy B: restore after failure', kind: 'kv', rows: [kv('Newly interrupted consumers', String(e.newlyInterrupted?.length ?? 0), 'derived'),
        kv('Already without power', String(e.alreadyWithoutPower?.length ?? 0), 'model'), kv('Restorable within modeled limits (some route alone)', String(g.restorableWithinLimits?.length ?? 0), 'derived'),
        kv('Potentially reconnectable, needs validation', String(g.reconnectableNeedsValidation?.length ?? 0), 'derived'), kv('Not reconnectable', String(g.notReconnectable?.length ?? 0), 'derived'),
        kv('Interrupted modelled demand', e.interruptedDemand?.text, 'model')] });
      s.push(routesTable('Strategy B restoration routes', e.routes));
      s.push({ title: 'Not verified by the model', kind: 'list', items: [...(r.unverified ?? []), ...(e.notes ?? [])] });
      break;
    }
    case 'LOAD_TRANSFER_SIMULATION': {
      if (!r.valid) { s.push({ title: 'Simulation', kind: 'list', items: [r.problem] }); break; }
      s.push({ title: 'Before and after', kind: 'table', columns: ['Transformer', 'Before', 'After', 'Recorded capacity', 'Utilisation before', 'Utilisation after'],
        rows: [r.source, r.receiving].filter(Boolean).map(x => [x.id, W(x.beforeW), W(x.afterW), W(x.capacityW), pct(x.beforePct), pct(x.afterPct)]) });
      s.push({ title: 'Transfer', kind: 'kv', rows: [kv('Route', r.routeId, 'model'), kv('Scenario', SCENARIO[r.scenario] ?? r.scenario, null), kv('Transferred demand', r.transferred?.text, 'model'),
        kv('Consumers moved', (r.transferred?.consumers ?? []).join(', '), 'model'), kv('Consumers remaining affected', String(r.remainingAffected ?? 0), 'derived'),
        kv('Capacity violations', (r.violations ?? []).map(v => v.text).join('; ') || 'None', 'derived'), kv('Assessment', STATUS[r.status] ?? r.status, 'derived'),
        ...(r.source?.beforeKind === 'user' ? [kv('Source loading before', `${W(r.source.beforeW)} (hypothetical)`, 'user')] : [])] });
      s.push({ title: 'Constraints and notes', kind: 'list', items: [...(r.flags ?? []).map(f => f.text), ...(r.unverified ?? []), ...(r.notes ?? [])] });
      break;
    }
    case 'ELECTRICAL_SCENARIO_COMPARISON': {
      s.push({ title: 'Options compared', kind: 'table', columns: ['Route', 'Receiving', 'Consumers', 'Demand moved', 'Remaining affected', 'Violations', 'Data completeness', 'Assessment'],
        rows: (r.rows ?? []).map(x => [x.routeId, x.receiver ?? '—', String(x.consumers), W(x.transferredW), x.remainingAffected ?? '—', String(x.violations ?? '—'), pct(x.completeness), STATUS[x.status] ?? x.status]) });
      s.push({ title: 'Notes', kind: 'list', items: [...(r.notes ?? []), ...(r.unverified ?? [])] });
      break;
    }
    default: s.push({ title: 'Analysis', kind: 'list', items: ['This analysis kind has no report layout.'] });
  }
  return s.filter(x => (x.kind === 'list' ? x.items?.length : x.kind === 'table' ? x.rows?.length : true));
}

/** The headline of an analysis, one sentence. */
export function analysisHeadline(r) {
  switch (r.kind) {
    case 'TRANSFORMER_CAPACITY': return `${r.assetId} is rated ${r.rated?.text ?? 'n/a'} with a recorded capacity of ${r.recordedCapacity?.text ?? 'n/a'}; the model puts its demand at ${r.demand?.text ?? 'n/a'}${r.utilisation?.active ? ` (${pct(r.utilisation.active.pct)} of the recorded capacity)` : ''}.`;
    case 'OVERLOAD_SIMULATION': return r.vsRating ? `At a hypothetical ${r.scenarioLoad?.text}, ${r.assetId} would be at ${pct(r.vsRating.pct)} of its ${r.vsRating.capacityText} rating${r.vsRating.status === 'EXCEEDED' ? `, ${r.vsRating.excessText} above it` : ''}.` : `${r.assetId} at a hypothetical ${r.scenarioLoad?.text}: no rating comparison (a power factor is needed).`;
    case 'LOAD_TRANSFER_ANALYSIS': return r.headline ?? 'Load transfer analysis.';
    case 'LOAD_TRANSFER_DIRECTION': return `${(r.routes ?? []).length} transfer route(s) from ${r.from}${r.to ? ` to ${r.to}` : ''}.`;
    case 'BACKUP_SUPPLY_ANALYSIS': return `If ${r.assetId} fails, ${r.emergency?.newlyInterrupted?.length ?? 0} consumers are interrupted; ${r.emergency?.segments?.restorableWithinLimits?.length ?? 0} could be restored within modeled limits by a single route.`;
    case 'LOAD_TRANSFER_SIMULATION': return r.valid ? `Transferring ${r.transferred?.text} from ${r.from} to ${r.to} via ${r.routeId}: ${r.receiving?.id ?? ''} goes from ${pct(r.receiving?.beforePct)} to ${pct(r.receiving?.afterPct)} of its recorded capacity${r.violations?.length ? `; ${r.violations.length} capacity violation(s)` : ''}.` : r.problem;
    case 'ELECTRICAL_SCENARIO_COMPARISON': return `${(r.rows ?? []).length} transfer options from ${r.from} compared; none is recommended.`;
    default: return '';
  }
}

/**
 * @param {{reportId, revision?, revisionOf?, request, project, model, now, illustrative?}} o request.analysis: {analysisId, tool, params, result, calculatedAt}
 */
export function buildElectricalSnapshot({ reportId, revision = 1, revisionOf = null, request, project, model, now }) {
  const a = request.analysis;
  const r = a.result;
  const generatedAt = new Date(now).toISOString();
  const title = TITLE[r.kind] ?? 'Electrical Analysis';
  const subject = r.assetId ?? (r.between ? r.between.join(' and ') : r.from) ?? '';
  const reportTitle = `${subject ? `${subject} ` : ''}${title}`.trim();
  const stem = s => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const day = generatedAt.slice(0, 10);
  const ids = [...new Set([r.assetId, ...(r.between ?? []), r.from, r.to].filter(x => typeof x === 'string'))];
  const sections = analysisSections(r);
  return {
    kind: 'ELECTRICAL', reportId, revision, revisionOf, generatedAt, project: { id: project.id, name: project.name ?? null }, model,
    request: { question: request.question, kind: 'ELECTRICAL', types: request.types, typeLabels: request.typeLabels, phrase: 'electrical assets', filters: {}, options: {}, outputs: request.outputs, recipientGroup: request.recipientGroup ?? null },
    names: { reportTitle, registerTitle: `${reportTitle} Workbook`, pdfFile: `${stem(reportTitle)}_${day}.pdf`, xlsxFile: `${stem(reportTitle)}_Workbook_${day}.xlsx`, emlFile: `${stem(reportTitle)}_Email_Draft_${day}.eml` },
    electrical: { analysisId: a.analysisId, tool: a.tool, params: a.params, calculatedAt: a.calculatedAt, analysisKind: r.kind, scenario: SCENARIO[r.scenario] ?? null, headline: analysisHeadline(r), sections, result: r, assetIds: ids },
    area: null, policy: {}, appliedCriteria: [],
    inventoryCoverage: { evaluated: ids.length, inScope: ids.length, excluded: 0, withDocuments: 0, successfullyAnalyzed: 0, withInspectionRecords: 0, insufficientEvidence: 0, failed: [] },
    summary: { included: ids.length, selected: ids.length, inspectionRequired: 0, reviewRecommended: 0, noRequirement: 0, insufficientEvidence: 0, mainReasons: [] },
    selectedIds: ids, reviewIds: [], assets: [], evaluated: [], sources: [], documentVersions: [], context: [],
    illustrative: Boolean(request.illustrative),
    limitations: [
      'Figures are modeled from the IFC model (ratings, recorded capacity, model-recorded demand, normal switch states, connectivity) and the reported status; no measured loading is available.',
      'Not an approved switching plan or engineering instruction: switching, protection, feeder and switch ratings need engineering validation.',
      `The analysis as calculated in the twin at ${String(a.calculatedAt ?? generatedAt).replace('T', ' ').slice(0, 16)} UTC (${a.analysisId}); it is not recalculated.`,
    ],
  };
}
