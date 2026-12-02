/**
 * Compact, cited digests of the twin's larger results for Claude: an asset's ACC document analysis
 * (server/ifcSpatial/docIntel.mjs), the fleet of recurring inspection findings, and an IFC version comparison
 * (server/ifcSpatial/compare.mjs). They keep what an answer needs (findings, trends, actions and their closure,
 * restrictions, specifications, what is missing) and a citation for each (file, page); they drop layout,
 * page text beyond a short excerpt, and anything a later tool can fetch again. Pure functions.
 */

const cut = (s, n = 220) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
/** "TX-M2_Inspection_2026-08-01.pdf p.3" from a docIntel citation. */
export const citeText = c => (c ? `${c.fileName ?? c.title ?? c.documentId}${c.page ? ` p.${c.page}` : ''}` : null);
const cites = list => [...new Set((list ?? []).filter(Boolean).map(citeText).filter(Boolean))].slice(0, 3);
const textOf = x => (typeof x === 'string' ? x : x?.text ?? x?.label ?? x?.description ?? '');

const arr = x => (Array.isArray(x) ? x : []);
/** One section of a digest: an unexpected shape drops that section (said in `incomplete`), never the whole answer. */
function safe(fn, name, gaps) { try { return fn(); } catch { gaps.push(name); return null; } }
/** Next steps for the question's focus first, then the general ones (docIntel groups them by topic). */
const FOCUS_STEPS = { REPLACEMENT_READINESS: 'replacement', MAINTENANCE_HISTORY: 'maintenance', CONDITION_TRENDS: 'condition', TECHNICAL_SPECIFICATIONS: 'specifications', INSPECTION_HISTORY: 'maintenance' };

/**
 * One asset's document analysis (server/ifcSpatial/docIntel.mjs analyzeAssetDocuments), condensed for an answer:
 * the latest inspection, the condition trend, open findings (trend, recurring), corrective actions and whether their
 * closure is documented, restrictions, documented specifications and what is missing, next steps, each with its file
 * and page.
 */
export function documentDigest(a, focus = null) {
  if (!a) return null;
  const gaps = [];
  const r = a.review ?? null;
  const ins = a.inspections ?? {};
  // Newest last, whatever order the analysis lists them in.
  const timeline = [...arr(ins.timeline)].sort((x, y) => String(x.inspectionDate ?? x.date ?? '').localeCompare(String(y.inspectionDate ?? y.date ?? '')));
  const latest = timeline.at(-1) ?? null;
  const out = arr(a.outstanding);
  const condText = c => (c ? `${c.label ?? ''}${Number.isFinite(c.score) ? ` (${c.score}/${c.scale ?? 5})` : ''}`.trim() || null : null);
  return {
    assetId: a.asset?.id ?? null, analysis: a.analysisType ?? focus ?? null, modelVersion: a.modelVersion ?? null,
    documents: { linked: a.documents?.linked ?? 0, analysed: a.documents?.analysed ?? 0, unreadable: a.documents?.unreadable ?? 0, byType: a.documents?.byType ?? {} },
    files: safe(() => arr(a.sources).slice(0, 10).map(x => ({ file: x.fileName ?? x.title, type: x.documentType ?? null, inspectionDate: x.inspectionDate ?? null, version: x.version ?? null,
      ...(x.status && !/^(OK|SUCCESS|EXTRACTED|TEXT|READ)$/i.test(x.status) ? { status: x.status } : {}) })), 'files', gaps) ?? [],
    inspections: { count: ins.count ?? timeline.length, dates: timeline.map(t => t.inspectionDate ?? t.date).filter(Boolean).slice(-6), undated: arr(ins.undated).length },
    latestInspection: safe(() => (latest ? { date: latest.inspectionDate ?? latest.date ?? null, report: latest.reportNumber ?? null, type: latest.type ?? null, condition: condText(latest.condition),
      mainFinding: latest.mainFinding?.text ? cut(latest.mainFinding.text, 200) : null, nextDue: latest.nextDue?.date ?? latest.nextDue ?? null,
      ...(latest.operatingLoad?.text ? { documentedOperatingLoad: cut(latest.operatingLoad.text, 160) } : {}), source: citeText({ fileName: latest.fileName, page: latest.dateCitation?.page }) } : null), 'latestInspection', gaps),
    ...(r ? {
      counts: r.counts ?? null,
      conditionTrend: safe(() => (Array.isArray(r.conditionTrend) ? r.conditionTrend.map(p => ({ date: p.date ?? null, condition: condText(p), source: citeText(p.citation) }))
        : r.conditionTrend ? cut(textOf(r.conditionTrend), 300) : null), 'conditionTrend', gaps),
      concerns: safe(() => arr(r.allConcerns ?? r.concerns).slice(0, 6).map(c => ({ text: cut(c.title && !String(c.text ?? '').startsWith(c.title) ? `${c.title}: ${c.text ?? ''}` : c.text, 260),
        severity: c.severity ?? null, trend: c.trend ?? null, sources: cites(c.citations) })), 'concerns', gaps) ?? [],
      openFindings: safe(() => arr(r.components).filter(c => c.open).slice(0, 10).map(c => ({ item: cut(c.item, 120), severity: c.severity ?? null, trend: c.trend ?? null, recurring: Boolean(c.recurring),
        history: c.basis ? cut(c.basis, 160) : null, latest: cut(c.latestNote, 200), sources: cites([arr(c.observations).at(-1)?.citation]) })), 'openFindings', gaps) ?? [],
      nextSteps: safe(() => {
        const ns = r.nextSteps;
        const groups = Array.isArray(ns) ? { general: ns } : ns && typeof ns === 'object' ? ns : {};
        const order = [FOCUS_STEPS[a.analysisType ?? focus], 'general', ...Object.keys(groups)].filter((k, i, all) => k && all.indexOf(k) === i);
        return order.flatMap(k => arr(groups[k])).slice(0, 6).map(x => cut(textOf(x), 220));
      }, 'nextSteps', gaps) ?? [],
      conclusion: r.conclusion ? cut(`${r.conclusion.title ? `${r.conclusion.title}: ` : ''}${textOf(r.conclusion)}`, 400) : null,
    } : {}),
    actions: safe(() => out.filter(x => x.kind === 'ACTION' || x.action).slice(0, 10).map(x => ({ action: cut(x.action ?? x.text, 200), priority: x.priority ?? null, due: x.due ?? null, raisedOn: x.raisedOn ?? null,
      closure: x.closure?.status ?? x.status ?? null, sources: cites([x.citation, x.closure?.citation]) })), 'actions', gaps) ?? [],
    restrictions: safe(() => [...out.filter(x => x.kind === 'RESTRICTION'), ...arr(latest?.restrictions)].slice(0, 6).map(x => ({ text: cut(textOf(x), 200), sources: cites([x.citation]) }))
      .filter((x, i, all) => all.findIndex(y => y.text === x.text) === i), 'restrictions', gaps) ?? [],
    specifications: safe(() => (a.specifications ? {
      documented: arr(a.specifications.keyFields).filter(f => !f.missing && f.value && f.value !== 'Not documented').slice(0, 14).map(f => ({ field: f.label, value: cut(f.value, 80), ...(f.source ? { source: citeText(f.source) } : {}), ...(f.conflict ? { conflict: true } : {}) })),
      missing: arr(a.specifications.missing).slice(0, 20), conflicts: arr(a.specifications.conflicts).length,
    } : null), 'specifications', gaps),
    worsening: safe(() => arr(a.worsening).slice(0, 5).map(m => ({ measurement: cut(m.label ?? m.item ?? m.key, 100), sources: cites(arr(m.points).slice(-2).map(p => p.citation)) })), 'worsening', gaps) ?? [],
    caveats: arr(a.caveats).slice(0, 4).map(c => cut(textOf(c), 200)),
    ...(gaps.length ? { incomplete: `Parts of the analysis could not be summarised: ${gaps.join(', ')}.` } : {}),
    source: 'ACC documents linked to the asset, read by the twin\'s document intelligence (text extraction; no OCR guesswork)',
  };
}

/** Recurring findings across assets (docTools.fleet()). */
export function fleetDigest(f) {
  const assets = (f?.assets ?? []).filter(x => x.recurring?.length);
  return {
    assetsRead: (f?.assets ?? []).length,
    withRecurringFindings: assets.slice(0, 30).map(x => ({ assetId: x.assetId, inspections: x.inspections ?? null, recurring: arr(x.recurring).slice(0, 5).map(r => ({ item: cut(r.item ?? r.text, 120), trend: r.trend ?? null,
      history: r.basis ? cut(r.basis, 160) : null, ...(r.count ?? r.reports ? { times: r.count ?? r.reports } : {}), sources: cites(r.citations ?? [r.citation]) })) })),
    source: 'ACC inspection reports of every asset with linked documents',
  };
}

/** An IFC version comparison, optionally only some kinds of change. */
export function comparisonDigest(result, { base, target, statuses = [] } = {}) {
  const all = result?.changes ?? [];
  // An element both moved and modified (status MOVED, modified: true) counts and filters as both.
  const kinds = c => [c.status, ...(c.status === 'MOVED' && c.modified ? ['MODIFIED'] : [])];
  const counts = { ADDED: 0, REMOVED: 0, MOVED: 0, MODIFIED: 0 };
  for (const c of all) for (const k of kinds(c)) counts[k] = (counts[k] ?? 0) + 1;
  const want = new Set(statuses);
  const list = all.filter(c => !want.size || kinds(c).some(k => want.has(k)));
  return {
    base, target, counts, statusUpdates: (result?.statusUpdates ?? []).length, unchanged: result?.summary?.unchanged ?? result?.unchanged ?? null,
    modelWide: (result?.modelWide ?? result?.modelWideChanges ?? []).slice(0, 4).map(m => cut(m.label ?? m.text ?? JSON.stringify(m), 160)),
    changes: list.slice(0, 60).map(c => ({ status: c.status, assetId: c.networkId ?? null, name: cut(c.name, 80), kind: c.kind ?? c.ifcClass,
      ...(c.moved || c.status === 'MOVED' ? { movedM: Number.isFinite(c.displacement?.distanceM ?? c.displacement?.distance) ? Math.round((c.displacement.distanceM ?? c.displacement.distance) * 10) / 10 : null } : {}),
      ...(c.status === 'MOVED' && c.modified ? { alsoModified: true } : {}),
      ...(c.modifications?.length ? { modifications: c.modifications.slice(0, 4).map(m => m.label) } : {}) })),
    ...(list.length > 60 ? { more: list.length - 60 } : {}),
    source: `IFC versions V${base} and V${target} from ACC, compared by GlobalId, name and position`,
  };
}

const RUNNING = new Set(['PENDING', 'ANALYZING', 'GENERATING']);
/** A generated report as Claude sees it: what it covers, its outcome, its files and draft (by reference, never contents). */
export function reportDigest(r) {
  if (!r) return null;
  const req = r.request ?? {};
  const s = r.summary ?? null;
  return {
    reportId: r.reportId, revision: r.revision ?? 1, revisionOf: r.revisionOf ?? null, status: r.status, running: RUNNING.has(r.status),
    kind: req.kind ?? null, request: cut(req.question, 200), about: (req.typeLabels ?? []).map(t => t.plural).filter(Boolean),
    filters: Object.fromEntries(Object.entries(req.filters ?? {}).filter(([, v]) => v)), options: Object.fromEntries(Object.entries(req.options ?? {}).filter(([, v]) => v)),
    ...(r.steps?.length ? { steps: r.steps.map(x => ({ step: x.label, state: x.state })) } : {}),
    ...(s ? { summary: { included: s.included ?? null, selected: s.selected ?? null, inspectionRequired: s.inspectionRequired ?? null, reviewRecommended: s.reviewRecommended ?? null,
      insufficientEvidence: s.insufficientEvidence ?? null, mainReasons: (s.mainReasons ?? []).slice(0, 4).map(x => cut(textOf(x), 160)) } } : {}),
    assets: (r.assets ?? []).slice(0, 40).map(a => ({ id: a.id, outcome: a.label ?? a.classification ?? null, priority: a.priority ?? null, condition: a.condition ?? null,
      latestInspection: a.latestInspection ?? null, nextDue: a.nextDue ?? null, reason: a.reason ? cut(a.reason, 160) : null })),
    ...((r.assets ?? []).length > 40 ? { moreAssets: r.assets.length - 40 } : {}),
    documentsRead: r.documentsRead ?? null,
    files: (r.artifacts ?? []).map(a => ({ artifactId: a.artifactId, type: a.type, filename: a.filename, status: a.status, ...(a.error ? { error: cut(a.error, 160) } : {}) })),
    emailDraft: r.emailDraft ? draftDigest(r.emailDraft, r.artifacts) : null,
    limitations: (r.limitations ?? []).slice(0, 4).map(x => cut(textOf(x), 200)),
    ...(r.error ? { error: cut(r.error, 200) } : {}),
    illustrative: r.illustrative || undefined,
  };
}

/** An email draft: who it is for, what it says (a preview), what is attached, and that it has not been sent. */
export function draftDigest(d, artifacts = []) {
  if (!d) return null;
  const typeOf = id => artifacts.find(a => a.artifactId === id)?.type ?? null;
  return {
    subject: cut(d.subject, 200), recipientGroup: d.recipientGroup ?? null, to: (d.to ?? []).length, cc: (d.cc ?? []).length,
    recipientsResolved: Boolean(d.recipientResolved || (d.to ?? []).length), style: d.style ?? 'standard', edited: Boolean(d.edited),
    attachments: (d.attachments ?? []).map(a => ({ type: typeOf(a.artifactId), filename: a.filename })),
    bodyPreview: cut(d.body, 700), state: d.sendState ?? 'DRAFT', sent: Boolean(d.sent),
  };
}
