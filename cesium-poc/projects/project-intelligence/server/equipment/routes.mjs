/**
 * Equipment Intelligence HTTP routes (Phase 2.5.2), under /api/project-intelligence/intel/equipment/. Project-scoped;
 * reading needs no rights, every change needs configuration rights (server-side). Restricted schedules are left out
 * entirely for users without rights, so nothing derived from them (values, comparisons, gaps) is shown either.
 *
 *   GET  /documents                       schedules processed and candidates in ACC (category "equipment schedule")
 *   POST /process {itemIds?}              read the candidates' current versions: extract, propose / reuse mappings, build records (rights)
 *   POST /upload {fileName, contentBase64, docId?}   a local schedule as a new version of `docId` (rights)
 *   GET  /documents/:docId                versions, tables (header, units, samples, mapping, limitations), changes
 *   PUT  /documents/:docId {restricted}   (rights)
 *   POST /mappings/:docId/:tableId/ai     AI mapping proposal (validated; never approved by itself) (rights)
 *   PUT  /mappings/:docId/:tableId {columns, category, typeColumn, template?}   approve a column mapping (rights)
 *   POST /profiles/:docId/ai · PUT /profiles/:docId {profile}   record-layout profile: AI proposal / approval (rights)
 *   GET  /templates
 *   GET  /register · GET /equipment/:key  register rows and one equipment profile
 *   GET  /gaps                            confirmed gaps (approved rules) · observations · unconfirmed requirements
 *   GET  /matches · PUT /matches/:key {action: confirm|reject|reset, elements}   schedule ↔ IFC (rights)
 *   GET  /comparison · PUT /comparison/:property {target, tolerance, approve}   schedule ↔ model (rights)
 *   GET  /links · PUT /links/:key {action}   the same equipment across documents (rights)
 *   GET  /settings · PUT /settings {precedence, identifierSources}   (rights)
 *   GET  /history · GET /audit
 */
import { createHash } from 'node:crypto';
import { ApsError } from '../../../../shared/server/aps/oauth.mjs';
import { knowledgeProviderFromEnv, replyJson } from '../knowledge/ai.mjs';
import { resolveRecord } from '../knowledge/service.mjs';
import { CATEGORIES, PROPERTIES, categoryById, customProperty, propertyById } from './catalogue.mjs';
import { extractTables, validProfile } from './extract.mjs';
import { proposeWithCategory, validMapping } from './mapping.mjs';
import { buildRecords, diffVersions, entityMetadata, equipmentEntities, refText } from './records.mjs';
import { EQUIPMENT_CLASSES, IFC_HINTS, compareValue, crossDocument, proposeMatches } from './match.mjs';
import { checkMapping, checkProfile, mappingCacheKey, mappingRequest, profileRequest } from './ai.mjs';
import { pdfPages } from '../pdfText.mjs';

const sha = s => createHash('sha256').update(s).digest('hex');
const READABLE = /\.(xlsx|csv|docx|pdf)$/i;
/** The spelling of an identifier most of the records use (the others are kept on the records). */
const commonSpelling = (rs, docSize = {}) => {
  const f = rs.filter(r => r.identifier);
  const n = s => f.filter(r => r.identifier === s).length, w = s => Math.max(...f.filter(r => r.identifier === s).map(r => docSize[r.source.docId] ?? 0));
  return [...new Set(f.map(r => r.identifier))].sort((a, b) => n(b) - n(a) || w(b) - w(a) || a.localeCompare(b))[0] ?? null; // ties: the larger schedule's spelling
};
const DOC_NUMBER = /\b([A-Z]{2,6}-[A-Z]{2,6}-[A-Z]{2,6}-\d{3,5})\b/;

export function createEquipmentRoutes({ root, requireConfigure, canConfigure, actor, env = process.env, provider: injected = undefined, models: modelSource, documents: documentSource, readAccFile, knowledgeState, projectContext }) {
  let providerInfo = injected !== undefined ? { provider: injected, label: injected ? injected.name ?? 'injected' : 'off' } : null;
  const ai = () => (providerInfo ??= knowledgeProviderFromEnv(env)).provider;
  const aiLabel = () => (providerInfo ??= knowledgeProviderFromEnv(env)).label;
  const by = req => `${actor?.(req) ?? 'user'}${canConfigure(req).basis ? ` (${canConfigure(req).basis})` : ''}`;
  const eq = store => store.equipment;
  const custom = store => eq(store).items('property').map(p => p);
  const docsOf = (store, { rights = true } = {}) => eq(store).documents().filter(d => d.current && (rights || !d.restricted));
  const settingsOf = store => eq(store).item('settings', 'project') ?? { precedence: 'not_established', identifierSources: [{ kind: 'attribute', name: 'Tag' }, { kind: 'attribute', name: 'Name' }] };

  // ---------------------------------------------------------------- processing
  const mappingId = (docId, signature) => `${docId}::${signature}`;
  /** The mapping that applies to a table: approved for this document and structure, else an approved template with the same structure, else a proposal. */
  function mappingFor(store, docId, table) {
    const own = eq(store).item('mapping', mappingId(docId, table.signature));
    if (own?.status === 'approved') return own;
    const tpl = eq(store).items('template').find(t => t.signature === table.signature && t.status === 'approved');
    if (tpl) return { ...tpl, status: 'approved', via: `template "${tpl.name}" (approved by ${tpl.by})` };
    return own ?? null;
  }
  function buildAll(store, doc) {
    const tables = doc.tables.map(t => {
      const mapping = mappingFor(store, doc.docId, t);
      const records = buildRecords(t, mapping, { docId: doc.docId, fileName: doc.fileName, version: doc.version, versionNumber: doc.versionNumber }, { custom: custom(store) });
      return { ...t, mappingStatus: mapping?.status ?? 'none', mappingVia: mapping?.via ?? null, records };
    });
    return { ...doc, tables, records: tables.flatMap(t => t.records), mappingStamp: sha(JSON.stringify(tables.map(t => [t.signature, mappingFor(store, doc.docId, t)?.columns, mappingFor(store, doc.docId, t)?.category, mappingFor(store, doc.docId, t)?.at]))).slice(0, 12) };
  }
  async function process(project, store, { bytes, fileName, docId, version, versionNumber, restricted = false, source }, req) {
    const started = Date.now(), mem = globalThis.process.memoryUsage().rss;
    const profile = eq(store).item('profile', docId);
    const x = await extractTables(bytes, fileName, { profile: profile?.status === 'approved' ? profile.profile : null });
    const docNumber = [fileName, ...x.notes.map(n => n.text), ...x.tables.flatMap(t => [t.name, ...t.notes.map(n => n.text)])].map(s => DOC_NUMBER.exec(s ?? '')?.[1]).find(Boolean) ?? null;
    // the comparison base: the most recent OTHER version of this document (re-reading the same version keeps its comparison)
    const prev = eq(store).documents().filter(d => d.docId === docId && d.version !== version).sort((a, b) => (b.versionNumber ?? 0) - (a.versionNumber ?? 0) || String(b.at).localeCompare(String(a.at)))[0] ?? null;
    for (const t of x.tables) {
      // a structure seen for the first time gets a deterministic proposal (never approved by itself)
      if (!mappingFor(store, docId, t)) {
        const p = proposeWithCategory(t, { custom: custom(store) });
        eq(store).saveItem('mapping', mappingId(docId, t.signature), 'proposed', { docId, signature: t.signature, table: t.name, source: 'deterministic', proposal: p,
          columns: p.columns.map(c => ({ index: c.index, property: c.status === 'proposed' ? c.proposal : null })), category: p.category.category, typeColumn: p.typeColumn, revalidation: prev ? 'the table structure is new in this version: the mapping must be approved again' : null }, 'system');
      }
    }
    const doc = buildAll(store, { docId, fileName, version, versionNumber, format: x.format, tables: x.tables, notes: x.notes, limitations: x.limitations, docNumber, restricted: restricted || prev?.restricted || false, source,
      processedAt: new Date().toISOString(), processing: { ms: Date.now() - started, rssDeltaMb: Math.round((globalThis.process.memoryUsage().rss - mem) / 1e5) / 10, aiRequests: 0 } });
    if (prev && prev.version !== version) {
      doc.changes = { from: prev.version, fromNumber: prev.versionNumber, ...diffVersions(prev.records ?? [], doc.records), mappingsToRevalidate: x.tables.filter(t => !prev.tables?.some(p => p.signature === t.signature)).map(t => t.name) };
      eq(store).audit('new_version', docId, { by: req ? by(req) : 'system', detail: { from: prev.versionNumber, to: versionNumber, added: doc.changes.added.length, removed: doc.changes.removed.length, changed: doc.changes.changed.length } });
    }
    eq(store).saveDocument(docId, version, strip(doc));
    eq(store).audit('process', `${fileName} ${version}`, { by: req ? by(req) : 'system', detail: { tables: x.tables.length, records: doc.records.length, limitations: x.limitations } });
    return summary(doc);
  }
  const strip = d => ({ ...d, tables: d.tables.map(({ records, ...t }) => t) });
  const summary = d => ({ docId: d.docId, fileName: d.fileName, version: d.version, versionNumber: d.versionNumber, tables: d.tables.length, records: d.records.length, limitations: d.limitations, changes: d.changes ?? null, docNumber: d.docNumber });
  function rebuild(store, docId) {
    const d = eq(store).documents().find(x => x.docId === docId && x.current);
    if (!d) return null;
    const nd = buildAll(store, d);
    eq(store).saveDocument(docId, d.version, strip(nd));
    return nd;
  }

  // ---------------------------------------------------------------- equipment and the engine
  function records(store, opts) { return docsOf(store, opts).flatMap(d => d.records ?? []); }
  const docSize = store => Object.fromEntries(docsOf(store).map(d => [d.docId, d.records?.length ?? 0]));
  /** The project's schedules as ONE engine "model" of equipment entities (requirements/routes.mjs runs equipment rules on it). */
  function entitiesOf(store, opts) {
    const linked = new Set(eq(store).items('link').filter(l => l.status === 'confirmed').map(l => l.id));
    return equipmentEntities(records(store, opts).filter(r => r.identifier), linked);
  }
  function engineModels(project, store = root.forProject(project.id)) {
    const docs = docsOf(store);
    if (!docs.length) return [];
    const ents = entitiesOf(store);
    const links = eq(store).items('link').map(l => `${l.id}:${l.status}`).sort();
    return [{ code: 'Equipment schedules', discipline: 'Equipment schedules', kind: 'schedule', versionId: sha(JSON.stringify([docs.map(d => [d.docId, d.version, d.mappingStamp]), links])).slice(0, 16), versionNumber: docs.map(d => d.versionNumber).join('/'),
      elements: ents.map(e => ({ globalId: e.id, ifcClass: e.category ?? 'other', name: e.identifier })),
      metadata: { metadataVersion: 1, elements: Object.fromEntries(ents.map(e => [e.id, entityMetadata(e)])) } }];
  }
  const ifcModels = project => (modelSource.list(project) ?? []).map(m => ({ ...m, elements: modelSource.elements(project, m.key) ?? [], metadata: modelSource.metadata(project, m.key) }));

  /**
   * Derived results are kept per project and permission scope under a signature of every source they depend on: the
   * schedule versions and mappings, the match / link / comparison decisions, the settings and the IFC model versions.
   * A new schedule or model version, or any decision, changes the signature, so a result is never reused after its
   * sources change. (Before: every request re-read and re-matched all IFC elements, even with no schedule.)
   */
  const memo = new Map();
  const signature = (project, store, opts) => sha(JSON.stringify([docsOf(store, opts).map(d => [d.docId, d.version, d.mappingStamp ?? null, d.at ?? null]),
    ['match', 'link', 'comparison', 'mapping', 'settings'].map(k => eq(store).items(k).map(x => [x.id, x.status, x.at])), settingsOf(store),
    (modelSource.list(project) ?? []).map(m => [m.code, m.key, m.versionId ?? null]), Boolean(opts?.rights)]));
  function memoised(name, project, store, opts, fn) {
    const key = `${project.id}|${name}|${opts?.rights ? 'rights' : 'read'}`, sig = signature(project, store, opts);
    const hit = memo.get(key);
    if (hit?.sig === sig) return hit.value;
    const value = fn();
    memo.set(key, { sig, value });
    return value;
  }
  function matchView(project, store, opts) {
    return memoised('matches', project, store, opts, () => {
      const approved = records(store, opts).filter(r => r.mappingStatus === 'approved');
      if (!approved.length) return []; // nothing to match: the IFC models are not read at all
      const decisions = new Map(eq(store).items('match').map(m => [m.id, m]));
      return proposeMatches(approved, ifcModels(project), { sources: settingsOf(store).identifierSources, decisions });
    });
  }
  /** Confirmed elements of an identifier key, still valid on the current models. */
  const confirmedElements = (m) => (m?.decision?.status === 'confirmed' && m.decision.state !== 'requires_revalidation' ? m.decision.elements : []);

  /** Comparison property map: approved items plus proposals from IFC property names. */
  function comparisonConfig(project, store) {
    const saved = new Map(eq(store).items('comparison').map(c => [c.id, c]));
    const names = new Map();
    for (const m of ifcModels(project)) for (const el of m.elements) if (EQUIPMENT_CLASSES.has(el.ifcClass)) for (const [pset, props] of Object.entries(el.properties ?? {})) for (const name of Object.keys(props)) names.set(`${pset}.${name}`, { pset, name });
    const out = [];
    for (const p of PROPERTIES) {
      if (saved.has(p.id)) { out.push(saved.get(p.id)); continue; }
      const re = IFC_HINTS[p.id];
      const cands = re ? [...names.values()].filter(n => re.test(n.name)) : [];
      if (cands.length) out.push({ id: p.id, property: p.id, status: cands.length === 1 ? 'proposed' : 'ambiguous', target: cands.length === 1 ? { kind: 'property', level: 'any', pset: cands[0].pset, name: cands[0].name } : null,
        candidates: cands.map(c => ({ kind: 'property', level: 'any', ...c })), tolerance: null, note: cands.length === 1 ? `IFC property "${cands[0].name}" matches the name of ${p.label}: confirm it holds the same quantity` : `several IFC properties could hold ${p.label}` });
    }
    return out;
  }
  function compareRecords(project, store, recs, elements, cfg = comparisonConfig(project, store)) {
    const models = ifcModels(project);
    const out = [];
    for (const e of elements) {
      const m = models.find(x => x.code === e.model);
      const el = m?.elements.find(x => x.globalId === e.globalId);
      if (!el) continue;
      const md = m.metadata?.elements?.[el.globalId] ?? null;
      for (const r of recs) for (const c of cfg.filter(x => x.target)) {
        if (!(c.property in r.props) && c.status !== 'approved') continue;
        if (!(c.property in r.props)) continue;
        out.push({ ...compareValue(r, el, md, { ...c, property: c.property }, { custom: custom(store) }), record: { id: r.id, fileName: r.source.fileName, ref: refText(r.source.ref) }, element: { model: e.model, globalId: el.globalId, name: el.name, versionNumber: m.versionNumber } });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- gaps and links to delivery
  function equipmentRuleResults(project, store, requirements) {
    return requirements.latestResults(project, store).filter(x => x.rule && store.requirements.rules().find(r => r.id === x.rule.id && r.version === x.rule.version)?.select?.target === 'equipment');
  }
  function deliveryLinks(project, store, docNumber, rights) {
    if (!docNumber) return { docNumber: null, deliverable: null, activities: [], responsible: null, note: 'no document number found in the schedule: deliverables and responsibility cannot be linked' };
    const ctx = projectContext(project);
    const deliverable = ctx.records.find(r => r.kind === 'deliverable' && r.id === docNumber) ?? null;
    // links come from the validated prerequisite register; readiness from the engine (at the activity's start when outside the window)
    const links = ctx.records.filter(r => r.kind === 'prerequisite' && r.prerequisiteId === docNumber);
    const acts = links.map(l => {
      const act = ctx.records.find(r => r.kind === 'activity' && r.id === l.activityId);
      const assessed = (ctx.full?.activities ?? []).find(a => a.activityId === l.activityId) ?? (act?.plannedStart ? ctx.assessAt?.(act.plannedStart)?.activities?.find(a => a.activityId === l.activityId) : null);
      return assessed ?? { activityId: l.activityId, name: act?.name ?? null, status: null, prerequisites: [{ refId: docNumber, gate: l.gate, classification: null }] };
    });
    const st = knowledgeState(store, { full: rights });
    const res = resolveRecord(st, ctx.records, docNumber, { showContacts: rights });
    const resp = res.responsible?.[0] ?? null;
    return { docNumber, deliverable: deliverable && { id: deliverable.id, title: deliverable.title ?? deliverable.name, status: deliverable.acceptance ?? deliverable.status ?? null },
      activities: acts.map(a => { const p = a.prerequisites.find(x => x.refId === docNumber); return { id: a.activityId, name: a.name, status: a.status, gate: p.gate ?? p.classification ?? null, prerequisiteState: p.state ?? null, classification: p.classification ?? null, blocker: p.classification === 'blocker' }; }),
      responsible: resp ? { role: resp.role, status: resp.status, contact: resp.contact?.status === 'established' || resp.contact?.people?.length ? resp.contact : null, contactNote: resp.contact?.note ?? null, evidence: resp.evidence } : null,
      contactNote: resp ? null : 'Contact not established: no document assigns responsibility for this schedule.' };
  }

  function gaps(project, store, requirements, rights) {
    const recs = records(store, { rights });
    const ruleResults = equipmentRuleResults(project, store, requirements);
    const required = new Map(); // property → [rule]
    const confirmed = [], insufficient = [];
    for (const x of ruleResults) {
      if (!x.run) continue;
      const rule = store.requirements.rules().find(r => r.id === x.rule.id && r.version === x.rule.version);
      for (const c of rule.checks) (required.get(c.target.property) ?? required.set(c.target.property, []).get(c.target.property)).push({ id: rule.id, version: rule.version, entities: rule.select.entities });
      const ents = new Map(entitiesOf(store, { rights }).map(en => [en.id, en]));
      for (const e of store.requirements.results(x.run.runId).filter(e => ['fail', 'insufficient', 'error'].includes(e.result))) {
        const en = ents.get(e.globalId);
        const r = en?.records[0];
        if (!r) continue; // a restricted schedule's equipment is not shown to users without rights
        // the delivery context comes from whichever linked schedule carries a document number (a deliverable)
        const doc = en.records.map(x => docsOf(store, { rights }).find(d => d.docId === x.source.docId)).find(d => d?.docNumber) ?? docsOf(store, { rights }).find(d => d.docId === r.source.docId);
        // exactly which required properties are missing / unusable, and what each linked schedule wrote
        const md = entityMetadata(en);
        const missing = rule.checks.map(c => c.target.property).filter(p => md.instance.Equipment[p]?.t !== 'schedule' || md.conflicting.includes(p) || md.unconfirmed.includes(p)).map(p => ({ property: p, label: propertyById(p, custom(store))?.label ?? p,
          written: en.records.map(x => ({ fileName: x.source.fileName, state: x.props[p] ? x.props[p].state : 'no column', raw: x.props[p]?.raw ?? null })) }));
        const item = { record: r.id, records: en.records.map(x => x.id), key: en.key, combined: en.combined, entityNote: en.note, identifier: commonSpelling(records(store, { rights }).filter(x => x.identifierKey === en.key), docSize(store)) ?? r.identifier, category: r.categoryLabel, fileName: en.records.map(x => x.source.fileName).join(' + '), ref: en.records.map(x => refText(x.source.ref)).join(' + '), rule: `${x.rule.id} v${x.rule.version}`, ruleTitle: x.rule.title,
          requirement: x.run.requirement && (rights || !x.run.requirement.restricted) ? { id: x.run.requirement.id, text: x.run.requirement.text, source: `${x.run.requirement.fileName} · ${x.run.requirement.location}` } : null,
          missing, expected: missing.length ? `${missing.map(m => m.label).join(', ')} stated` : e.expected, ruleExpected: e.expected, actual: e.actual ?? null,
          reason: missing.length ? missing.map(m => (md.conflicting.includes(m.property) ? `${m.label}: the schedules disagree (${en.records.filter(x => x.props[m.property]?.state === 'value').map(x => `${x.props[m.property].raw} ${x.props[m.property].unitRaw ?? ''} in ${x.source.fileName}`).join(' vs ')}); neither is assumed`
            : `${m.label}: ${m.written.map(w => `${w.state === 'empty' ? 'blank' : w.state.replace(/_/g, ' ')} in ${w.fileName}`).join('; ')}`)).join(' · ') : e.reason, result: e.result, stale: x.stale, delivery: deliveryLinks(project, store, doc?.docNumber, rights) };
        (e.result === 'fail' ? confirmed : insufficient).push(item);
      }
    }
    const observations = [];
    for (const r of recs.filter(x => x.mappingStatus === 'approved')) {
      for (const p of PROPERTIES.filter(p => !['identifier', 'equipment_type', 'description'].includes(p.id) && (!p.categories.length || p.categories.includes(r.category)))) {
        const v = r.props[p.id];
        if (v && v.state === 'value') continue;
        if (!v) continue; // a column the schedule does not have is not "missing" from a row
        const isRequired = (required.get(p.id) ?? []).some(x => x.entities.includes('*') || x.entities.includes(r.category));
        if (isRequired) continue;
        observations.push({ record: r.id, identifier: r.identifier, property: p.id, label: p.label, state: v.state, written: v.raw ?? '', fileName: r.source.fileName, ref: refText(r.source.ref), note: v.state === 'empty' ? `not stated (${v.empty?.replace(/_/g, ' ')}); no approved requirement makes it mandatory: an observation, not a failure` : v.reason ?? v.state });
      }
    }
    const reqs = store.requirements.requirements().filter(q => q.current && q.statementType === 'mandatory' && /equipment schedule|schedule/i.test(q.text ?? '') && (rights || !q.restricted));
    const approvedFor = new Set(store.requirements.rules().filter(r => r.status === 'approved' && r.select?.target === 'equipment').map(r => r.requirementId));
    const unconfirmed = reqs.filter(q => !approvedFor.has(q.id)).map(q => ({ id: q.id, text: q.text, source: `${q.fileName} · ${q.location}`, note: 'No approved equipment rule yet: until one is approved, missing values for it are observations.' }));
    // completeness per required property over the equipment its approved rules apply to: populated, actual zero, missing,
    // stated as unavailable (TBC), not applicable (N/A) and conflicting are counted apart; nothing is resolved here
    const ents = entitiesOf(store, { rights });
    const coverage = [...required.entries()].map(([property, rules]) => {
      const scope = [...new Set(rules.flatMap(r => r.entities ?? []))];
      const c = { property, label: propertyById(property, custom(store))?.label ?? property, rules: rules.map(r => r.id), applicable: 0, populated: 0, zero: 0, missing: 0, unavailable: 0, notApplicable: 0, conflicting: 0, unconfirmed: 0, sources: new Set() };
      for (const en of ents) {
        if (scope.length && !scope.includes(en.category)) continue;
        c.applicable += 1;
        for (const r of en.records) c.sources.add(r.source.fileName);
        const md = entityMetadata(en), v = md.instance.Equipment[property];
        const markers = en.records.map(r => String(r.props[property]?.empty ?? '').trim()).filter(Boolean);
        if (md.conflicting.includes(property)) c.conflicting += 1;
        else if (md.unconfirmed.includes(property)) c.unconfirmed += 1;
        else if (v?.t === 'schedule') { if (Number(v.v) === 0 && typeof v.v !== 'string') c.zero += 1; else c.populated += 1; }
        else if (markers.some(m => /^(n\/?a|not applicable)$/i.test(m))) c.notApplicable += 1;
        else if (markers.some(m => /^(tbc|tba|tbd|to be (confirmed|advised|determined))$/i.test(m))) c.unavailable += 1;
        else c.missing += 1;
      }
      return { ...c, sources: [...c.sources] };
    });
    return { confirmed, insufficient, observations, unconfirmed, coverage, required: [...required.entries()].map(([property, rules]) => ({ property, label: propertyById(property, custom(store))?.label ?? property, rules })) };
  }

  // ---------------------------------------------------------------- register and profile
  function register(project, store, rights, requirements) {
    const recs = records(store, { rights });
    const noModels = !(modelSource.list(project) ?? []).length;
    const matches = new Map(noModels ? [] : matchView(project, store, { rights }).map(m => [m.key, m]));
    const g = gaps(project, store, requirements, rights);
    const groups = new Map();
    for (const r of recs) { const k = r.identifierKey ?? r.id; (groups.get(k) ?? groups.set(k, []).get(k)).push(r); }
    return [...groups.entries()].map(([key, rs]) => {
      const m = matches.get(key);
      const props = rs.flatMap(r => Object.values(r.props));
      const stated = props.filter(p => p.state === 'value').length;
      const identifier = commonSpelling(rs, docSize(store)) ?? rs[0].identifier; // the spelling most schedules use
      return { key, identifier, spellings: [...new Set(rs.map(r => r.identifier).filter(Boolean))], category: rs.find(r => r.category)?.categoryLabel ?? null, system: rs.find(r => r.system)?.system ?? null, location: rs.find(r => r.location)?.location ?? null,
        description: rs.find(r => r.description)?.description ?? null, sources: [...new Set(rs.map(r => r.source.fileName))], rows: rs.length,
        mapping: rs.every(r => r.mappingStatus === 'approved') ? 'approved' : 'unconfirmed',
        ifc: noModels ? 'no model' : !m ? 'mapping first' : m.decision?.status === 'confirmed' ? (m.decision.state === 'requires_revalidation' ? 'revalidate' : 'confirmed') : m.decision?.status === 'rejected' ? 'rejected' : m.status,
        completeness: props.length ? Math.round((stated / props.length) * 100) : null,
        gaps: g.confirmed.filter(x => rs.some(r => x.records.includes(r.id))).length, observations: g.observations.filter(x => rs.some(r => r.id === x.record)).length };
    }).sort((a, b) => String(a.identifier).localeCompare(String(b.identifier), undefined, { numeric: true }));
  }
  function profile(project, store, key, rights, requirements) {
    const recs = records(store, { rights }).filter(r => (r.identifierKey ?? r.id) === key);
    if (!recs.length) throw new ApsError('NOT_FOUND', 404, 'No such equipment in this project.');
    const match = matchView(project, store, { rights }).find(m => m.key === key) ?? null;
    const els = confirmedElements(match);
    const link = eq(store).item('link', key);
    const cross = crossDocument(recs, { custom: custom(store) });
    const g = gaps(project, store, requirements, rights);
    const docs = docsOf(store, { rights });
    const delivery = [...new Set(recs.map(r => docs.find(d => d.docId === r.source.docId)?.docNumber).filter(Boolean))].map(n => deliveryLinks(project, store, n, rights));
    const setting = settingsOf(store);
    const comparisons = els.length ? compareRecords(project, store, recs, els) : [];
    const models = ifcModels(project);
    const conflicts = [...cross.comparisons.filter(c => c.status === 'conflict').map(c => ({ kind: 'between documents', ...c })), ...comparisons.filter(c => c.status === 'conflict').map(c => ({ kind: 'schedule vs model', ...c }))];
    const myGaps = g.confirmed.filter(x => recs.some(r => x.records.includes(r.id)));
    const next = myGaps.length ? `Ask ${delivery[0]?.responsible?.role ?? 'the schedule author (contact not established)'} to provide ${[...new Set(myGaps.map(x => x.expected))].slice(0, 3).join('; ')}`
      : conflicts.length ? `Resolve ${conflicts.length} conflicting value(s) with the authors${setting.precedence === 'not_established' ? ' (source precedence not established: neither source is assumed right)' : ` (${setting.precedence} takes precedence by an authorised decision)`}`
        : match?.status === 'ambiguous' && !els.length ? 'Choose which IFC element(s) this equipment is (several candidates)' : match?.status === 'proposed' && !els.length ? 'Confirm the proposed IFC element' : 'No action: no gap or conflict found';
    return { key, identifier: commonSpelling(recs, docSize(store)) ?? recs[0].identifier, category: recs.find(r => r.category)?.categoryLabel ?? null, system: recs.find(r => r.system)?.system ?? null, location: recs.find(r => r.location)?.location ?? null,
      records: recs.map(r => ({ id: r.id, fileName: r.source.fileName, version: r.source.versionNumber, table: r.source.table, ref: refText(r.source.ref), mappingStatus: r.mappingStatus, categorySource: r.categorySource,
        props: Object.fromEntries(Object.entries(r.props).map(([k, p]) => [k, { label: propertyById(k, custom(store))?.label ?? k, ...p }])), original: r.original })),
      crossDocument: { link: link ? { status: link.status, by: link.by, at: link.at } : { status: recs.length > 1 && new Set(recs.map(r => r.source.docId)).size > 1 ? 'proposed' : 'single source' }, ...cross },
      match: match && { status: match.status, reason: match.reason, candidates: match.candidates, decision: match.decision }, elements: els.map(e => { const m = models.find(x => x.code === e.model); const el = m?.elements.find(x => x.globalId === e.globalId); return { ...e, name: el?.name ?? null, ifcClass: el?.ifcClass ?? null, versionNumber: m?.versionNumber ?? null, hasGeometry: Boolean(el?.bbox) }; }),
      comparisons, conflicts, gaps: myGaps, observations: g.observations.filter(x => recs.some(r => r.id === x.record)), delivery, precedence: setting.precedence, nextAction: next,
      knowledge: [...new Set(recs.map(r => r.system).filter(Boolean))].map(s => ({ type: 'belongs_to_system', object: s })).concat(els.map(e => ({ type: 'represented_by', object: `${e.model} ${e.globalId}` })), recs.map(r => ({ type: 'described_by', object: `${r.source.fileName} (${refText(r.source.ref)})` })),
        g.required.filter(x => x.rules.some(rr => rr.entities.includes('*') || recs.some(r => rr.entities.includes(r.category)))).map(x => ({ type: 'requires_property', object: x.label })),
        delivery.flatMap(d => [d.responsible ? { type: 'information_provided_by', object: d.responsible.role } : { type: 'information_provided_by', object: 'Contact not established' }, d.deliverable ? { type: 'required_by_deliverable', object: d.deliverable.id } : null, ...d.activities.map(a => ({ type: 'required_by_activity', object: a.id }))]).filter(Boolean)) };
  }

  // ---------------------------------------------------------------- HTTP
  async function handle(req, res, path, url, method, project, sendJson, readBody, requirements) {
    if (!path.startsWith('/intel/equipment/')) return false;
    const store = root.forProject(project.id);
    const rights = canConfigure(req).ok;
    const sub = path.slice('/intel/equipment'.length);
    let m;
    if (method === 'GET' && sub === '/documents') {
      const docs = eq(store).documents().filter(d => rights || !d.restricted);
      const candidates = (documentSource(project) ?? []).filter(d => READABLE.test(d.name)).map(d => ({ ...d, processed: docs.some(x => x.docId === d.itemId && x.version === d.versionId) }));
      sendJson(res, 200, { documents: docs.map(d => ({ docId: d.docId, fileName: d.fileName, version: d.version, versionNumber: d.versionNumber, current: d.current, restricted: Boolean(d.restricted), format: d.format, docNumber: d.docNumber, processedAt: d.processedAt, processing: d.processing,
        tables: d.tables.map(t => ({ id: t.id, name: t.name, location: t.location, rows: t.rows.length, signature: t.signature, mapping: mappingFor(store, d.docId, t)?.status ?? 'none', via: mappingFor(store, d.docId, t)?.via ?? null })), limitations: d.limitations, changes: d.changes ?? null })),
        candidates, ai: aiLabel(), canEdit: rights });
      return true;
    }
    if (method === 'POST' && sub === '/process') {
      requireConfigure(req);
      const body = await readBody(req);
      const wanted = new Set(body.itemIds ?? []);
      const out = [];
      for (const d of (documentSource(project) ?? []).filter(x => READABLE.test(x.name) && (!wanted.size || wanted.has(x.itemId)))) {
        if (!body.force && eq(store).documents().some(x => x.docId === d.itemId && x.version === d.versionId)) { out.push({ fileName: d.name, skipped: 'this version is already processed' }); continue; }
        try { out.push(await process(project, store, { bytes: await readAccFile(req, d.itemId, d.versionId, project), fileName: d.name, docId: d.itemId, version: d.versionId, versionNumber: d.versionNumber, source: 'acc' }, req)); }
        catch (error) { out.push({ fileName: d.name, error: error.message }); }
      }
      sendJson(res, 200, { results: out });
      return true;
    }
    if (method === 'POST' && sub === '/upload') {
      requireConfigure(req);
      const body = await readBody(req, 30 * 1024 * 1024);
      if (!body.fileName || !body.contentBase64) throw new ApsError('INVALID', 400, 'fileName and contentBase64 are required.');
      const docId = String(body.docId ?? `upload:${body.fileName}`);
      const n = eq(store).documents().filter(d => d.docId === docId).length + 1;
      sendJson(res, 200, await process(project, store, { bytes: Buffer.from(String(body.contentBase64), 'base64'), fileName: String(body.fileName).slice(0, 200), docId, version: `upload-v${n}`, versionNumber: n, restricted: Boolean(body.restricted), source: 'upload' }, req));
      return true;
    }
    if ((m = /^\/documents\/(.+)$/.exec(sub))) {
      const docId = decodeURIComponent(m[1]);
      const versions = eq(store).documents().filter(d => d.docId === docId);
      if (!versions.length || (!rights && versions.some(v => v.restricted))) throw new ApsError('NOT_FOUND', 404, 'No such schedule in this project.');
      if (method === 'PUT') {
        requireConfigure(req);
        const body = await readBody(req);
        for (const v of versions) eq(store).saveDocument(docId, v.version, { ...v, restricted: Boolean(body.restricted) });
        const cur = versions.find(v => v.current); if (cur) eq(store).saveDocument(docId, cur.version, { ...cur, restricted: Boolean(body.restricted) });
        eq(store).audit('restricted', docId, { by: by(req), detail: { restricted: Boolean(body.restricted) } });
        sendJson(res, 200, { ok: true });
        return true;
      }
      const cur = versions.find(v => v.current);
      sendJson(res, 200, { docId, fileName: cur.fileName, docNumber: cur.docNumber, restricted: Boolean(cur.restricted), limitations: cur.limitations, notes: cur.notes, changes: cur.changes ?? null, processing: cur.processing,
        versions: versions.map(v => ({ version: v.version, versionNumber: v.versionNumber, current: v.current, processedAt: v.processedAt, records: v.records?.length ?? 0, changes: v.changes ?? null })),
        tables: cur.tables.map(t => { const mp = mappingFor(store, docId, t); const own = eq(store).item('mapping', mappingId(docId, t.signature)); return { id: t.id, name: t.name, location: t.location, signature: t.signature, numberFormat: t.numberFormat, skippedHeaders: t.skippedHeaders, notes: t.notes, layout: t.layout ?? 'table',
          header: t.header, rows: t.rows.length, sample: t.rows.slice(0, 6), mapping: mp && { status: mp.status, via: mp.via ?? null, columns: mp.columns, category: mp.category, typeColumn: mp.typeColumn, by: mp.by, at: mp.at, revalidation: own?.revalidation ?? null },
          proposal: own?.proposal ?? null, ai: own?.ai ?? null }; }), canEdit: rights });
      return true;
    }
    if ((m = /^\/mappings\/(.+)\/(T\d+)(\/ai)?$/.exec(sub))) {
      requireConfigure(req);
      const docId = decodeURIComponent(m[1]);
      const doc = docsOf(store).find(d => d.docId === docId);
      const table = doc?.tables.find(t => t.id === m[2]);
      if (!table) throw new ApsError('NOT_FOUND', 404, 'No such table.');
      const id = mappingId(docId, table.signature), own = eq(store).item('mapping', id);
      if (method === 'POST' && m[3]) {
        const provider = ai();
        if (!provider) throw new ApsError('AI_UNAVAILABLE', 503, `AI mapping is not available (${aiLabel()}). Map the columns by hand; approved mappings keep working.`);
        const request = mappingRequest(table, { custom: custom(store) });
        const cacheKey = mappingCacheKey(provider.model ?? '', request);
        let answer = store.knowledge.cacheGet(cacheKey);
        if (!answer) {
          try { answer = replyJson(await provider.complete(request)); } catch (error) { eq(store).audit('ai_failed', id, { by: by(req), detail: { error: String(error.message).slice(0, 200) } }); throw new ApsError('AI_FAILED', 502, `AI mapping failed: ${String(error.message).slice(0, 160)}. Nothing was changed; map the columns by hand or retry.`); }
          store.knowledge.cachePut(cacheKey, provider.model ?? null, answer);
          doc.processing = { ...doc.processing, aiRequests: (doc.processing?.aiRequests ?? 0) + 1 }; eq(store).saveDocument(doc.docId, doc.version, strip(doc));
        }
        const checked = checkMapping(answer, table, { custom: custom(store) });
        eq(store).saveItem('mapping', id, own?.status === 'approved' ? 'approved' : 'proposed', { ...(own ?? { docId, signature: table.signature, table: table.name }), ai: { ...checked, model: provider.model ?? null, at: new Date().toISOString() } }, own?.by ?? 'system');
        eq(store).audit('ai_mapping', id, { by: by(req), detail: { proposed: checked.columns.filter(c => c.property).length, rejected: checked.rejected } });
        sendJson(res, 200, { ai: checked, note: 'AI proposal only: an authorised user approves the mapping.' });
        return true;
      }
      if (method === 'PUT' && !m[3]) {
        const body = await readBody(req);
        const v = validMapping(table, body, { custom: custom(store) });
        eq(store).saveItem('mapping', id, 'approved', { ...(own ?? {}), docId, signature: table.signature, table: table.name, ...v, source: body.source ?? 'manual', revalidation: null }, by(req));
        if (body.template) eq(store).saveItem('template', String(body.template).slice(0, 80), 'approved', { name: String(body.template).slice(0, 80), signature: table.signature, ...v, fromDoc: doc.fileName }, by(req));
        eq(store).audit('approve_mapping', `${doc.fileName} › ${table.name}`, { by: by(req), detail: { columns: v.columns.filter(c => c.property).map(c => `${table.header.find(h => h.index === c.index)?.label} → ${c.property}`), category: v.category, template: body.template ?? null }, note: body.note ?? null });
        const nd = rebuild(store, docId);
        sendJson(res, 200, { ok: true, records: nd.records.length });
        return true;
      }
    }
    if ((m = /^\/profiles\/(.+?)(\/ai)?$/.exec(sub))) {
      requireConfigure(req);
      const docId = decodeURIComponent(m[1]);
      const cand = (documentSource(project) ?? []).find(d => d.itemId === docId);
      if (method === 'POST' && m[2]) {
        const provider = ai();
        if (!provider) throw new ApsError('AI_UNAVAILABLE', 503, `AI structure proposals are not available (${aiLabel()}). Write the layout profile by hand.`);
        if (!cand || !/\.pdf$/i.test(cand.name)) throw new ApsError('INVALID', 400, 'Record layouts are proposed for PDF schedules in this project.');
        const pages = await pdfPages(await readAccFile(req, cand.itemId, cand.versionId, project));
        const sample = pages.flatMap(p => p.lines).slice(0, 80);
        let answer; try { answer = replyJson(await provider.complete(profileRequest(sample))); } catch (error) { throw new ApsError('AI_FAILED', 502, `AI structure proposal failed: ${String(error.message).slice(0, 160)}`); }
        const checked = checkProfile(answer);
        if (checked.profile) eq(store).saveItem('profile', docId, 'proposed', { profile: checked.profile, reason: checked.reason, source: 'ai' }, 'system');
        sendJson(res, 200, checked);
        return true;
      }
      if (method === 'PUT') {
        const body = await readBody(req);
        const profileOk = validProfile(body.profile);
        eq(store).saveItem('profile', docId, 'approved', { profile: profileOk, source: body.source ?? 'manual' }, by(req));
        eq(store).audit('approve_profile', docId, { by: by(req), detail: profileOk });
        sendJson(res, 200, { ok: true, profile: profileOk, note: 'Re-process the schedule to read it with the approved layout.' });
        return true;
      }
    }
    if (method === 'GET' && sub === '/templates') { sendJson(res, 200, { templates: eq(store).items('template'), profiles: eq(store).items('profile'), properties: custom(store) }); return true; }
    if (method === 'POST' && sub === '/properties') { requireConfigure(req); const p = customProperty(await readBody(req)); eq(store).saveItem('property', p.id, 'approved', p, by(req)); sendJson(res, 201, { property: p }); return true; }
    if (method === 'GET' && sub === '/catalogue') { sendJson(res, 200, { properties: [...PROPERTIES, ...custom(store)], categories: CATEGORIES }); return true; }
    if (method === 'GET' && sub === '/register') { sendJson(res, 200, { equipment: register(project, store, rights, requirements), models: (modelSource.list(project) ?? []).length, canEdit: rights }); return true; }
    if (method === 'GET' && (m = /^\/equipment\/([^/]+)$/.exec(sub))) { sendJson(res, 200, profile(project, store, decodeURIComponent(m[1]), rights, requirements)); return true; }
    if (method === 'GET' && sub === '/gaps') { sendJson(res, 200, gaps(project, store, requirements, rights)); return true; }
    if (method === 'GET' && sub === '/matches') {
      const all = matchView(project, store, { rights });
      const claimed = new Set(all.flatMap(x => [...x.candidates.map(c => `${c.model}|${c.globalId}`), ...(x.decision?.elements ?? []).map(e => `${e.model}|${e.globalId}`)]));
      const unmatchedElements = ifcModels(project).flatMap(mm => mm.elements.filter(el => EQUIPMENT_CLASSES.has(el.ifcClass) && !claimed.has(`${mm.code}|${el.globalId}`)).map(el => ({ model: mm.code, globalId: el.globalId, name: el.name, tag: el.tag ?? null, ifcClass: el.ifcClass })));
      sendJson(res, 200, { matches: all, unmatchedElements, models: (modelSource.list(project) ?? []).map(x => ({ code: x.code, versionNumber: x.versionNumber })), canEdit: rights });
      return true;
    }
    if (method === 'PUT' && (m = /^\/matches\/([^/]+)$/.exec(sub))) {
      requireConfigure(req);
      const key = decodeURIComponent(m[1]);
      const body = await readBody(req);
      const mv = matchView(project, store, {}).find(x => x.key === key);
      if (!mv) throw new ApsError('NOT_FOUND', 404, 'No schedule equipment with this identifier.');
      if (body.action === 'reset') { eq(store).deleteItem('match', key); eq(store).audit('match_reset', key, { by: by(req) }); sendJson(res, 200, { ok: true }); return true; }
      if (body.action === 'reject') { eq(store).saveItem('match', key, 'rejected', { status: 'rejected', elements: [], note: body.note ?? null }, by(req)); eq(store).audit('match_reject', key, { by: by(req), note: body.note ?? null }); sendJson(res, 200, { ok: true }); return true; }
      if (body.action !== 'confirm') throw new ApsError('INVALID', 400, 'action is confirm, reject or reset.');
      const els = (body.elements ?? mv.candidates.map(c => ({ model: c.model, globalId: c.globalId }))).map(e => ({ model: String(e.model), globalId: String(e.globalId) }));
      if (!els.length) throw new ApsError('INVALID', 400, 'Choose the element(s) to confirm.');
      if (!body.elements && mv.status !== 'proposed') throw new ApsError('CHOICE_REQUIRED', 409, `This match is ${mv.status}: ${mv.reason}. Choose the element(s) explicitly.`);
      const bad = els.filter(e => !mv.candidates.some(c => c.model === e.model && c.globalId === e.globalId));
      if (bad.length) throw new ApsError('INVALID', 400, `Only candidate elements carrying the identifier can be confirmed (${bad.map(b => b.globalId).join(', ')} is not one).`);
      const versions = Object.fromEntries((modelSource.list(project) ?? []).map(x => [x.code, x.versionId]));
      eq(store).saveItem('match', key, 'confirmed', { status: 'confirmed', elements: els.map(e => ({ ...e, versionId: versions[e.model] ?? null })), basis: mv.reason, note: body.note ?? null }, by(req));
      eq(store).audit('match_confirm', key, { by: by(req), detail: { elements: els, basis: mv.reason }, note: body.note ?? null });
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (method === 'GET' && sub === '/comparison') {
      // the IFC property configuration is read only when asked for (Mapping & Sources) or when something can be compared
      const wantConfig = url.searchParams.get('config') === '1';
      const { cfg, rows, suggested } = memoised(wantConfig ? 'comparison+config' : 'comparison', project, store, { rights }, () => {
        const views = matchView(project, store, { rights });
        const cfg0 = wantConfig || views.some(mv => confirmedElements(mv).length) ? comparisonConfig(project, store) : [];
        const rows0 = [];
        let suggested0 = 0;
        for (const mv of views) {
          const els = confirmedElements(mv);
          if (!els.length) { if (!mv.decision && ['proposed', 'ambiguous'].includes(mv.status)) suggested0 += 1; continue; }
          const recs = records(store, { rights }).filter(r => r.identifierKey === mv.key);
          rows0.push({ key: mv.key, identifier: mv.identifier, decisionState: mv.decision.state, elements: els, results: compareRecords(project, store, recs, els, cfg0) });
        }
        return { cfg: cfg0, rows: rows0, suggested: suggested0 };
      });
      sendJson(res, 200, { available: (modelSource.list(project) ?? []).length > 0, note: (modelSource.list(project) ?? []).length ? null : 'No IFC model is processed for this project: schedule-to-model comparison is unavailable. The register and schedule validation still work.',
        precedence: settingsOf(store).precedence, config: cfg, rows, suggested, scheduleRecords: records(store, { rights }).length, canEdit: rights });
      return true;
    }
    if (method === 'PUT' && (m = /^\/comparison\/([a-z][a-z0-9_]*)$/.exec(sub))) {
      requireConfigure(req);
      const body = await readBody(req);
      const prop = propertyById(m[1], custom(store));
      if (!prop) throw new ApsError('INVALID', 400, 'Unknown equipment property.');
      const t = body.target;
      if (!t || t.kind !== 'property' || !t.pset || !t.name) throw new ApsError('INVALID', 400, 'target {kind: "property", pset, name} is required.');
      const tol = body.tolerance ? { abs: body.tolerance.abs !== undefined ? Number(body.tolerance.abs) : undefined, rel: body.tolerance.rel !== undefined ? Number(body.tolerance.rel) : undefined } : null;
      if (tol && [tol.abs, tol.rel].some(x => x !== undefined && (!Number.isFinite(x) || x < 0))) throw new ApsError('INVALID', 400, 'A tolerance is a non-negative number.');
      eq(store).saveItem('comparison', prop.id, body.approve ? 'approved' : 'proposed', { property: prop.id, target: { kind: 'property', level: t.level ?? 'any', pset: String(t.pset), name: String(t.name) }, tolerance: tol, note: body.note ?? null }, by(req));
      eq(store).audit(body.approve ? 'approve_comparison' : 'propose_comparison', prop.id, { by: by(req), detail: { target: t, tolerance: tol } });
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (method === 'GET' && sub === '/links') {
      const recs = records(store, { rights }).filter(r => r.mappingStatus === 'approved');
      const groups = new Map(); for (const r of recs) if (r.identifierKey) (groups.get(r.identifierKey) ?? groups.set(r.identifierKey, []).get(r.identifierKey)).push(r);
      sendJson(res, 200, { links: [...groups.entries()].filter(([, rs]) => new Set(rs.map(r => r.source.docId)).size > 1).map(([key, rs]) => ({ key, identifier: commonSpelling(rs, docSize(store)), documents: rs.map(r => ({ fileName: r.source.fileName, identifier: r.identifier, ref: refText(r.source.ref) })),
        basis: new Set(rs.map(r => r.identifier)).size === 1 ? 'same identifier' : `normalised identifier (${[...new Set(rs.map(r => r.identifier))].join(' / ')})`, decision: eq(store).item('link', key) })) });
      return true;
    }
    if (method === 'PUT' && (m = /^\/links\/([^/]+)$/.exec(sub))) {
      requireConfigure(req);
      const body = await readBody(req);
      if (!['confirm', 'reject'].includes(body.action)) throw new ApsError('INVALID', 400, 'action is confirm or reject.');
      eq(store).saveItem('link', decodeURIComponent(m[1]), body.action === 'confirm' ? 'confirmed' : 'rejected', { note: body.note ?? null }, by(req));
      eq(store).audit(`link_${body.action}`, decodeURIComponent(m[1]), { by: by(req), note: body.note ?? null });
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (sub === '/settings') {
      if (method === 'GET') { sendJson(res, 200, settingsOf(store)); return true; }
      requireConfigure(req);
      const body = await readBody(req);
      const cur = settingsOf(store);
      const precedence = body.precedence ?? cur.precedence;
      if (!['not_established', 'schedule', 'model'].includes(precedence)) throw new ApsError('INVALID', 400, 'precedence is not_established, schedule or model.');
      if (precedence !== cur.precedence && precedence !== 'not_established' && !String(body.basis ?? '').trim()) throw new ApsError('INVALID', 400, 'Setting source precedence needs its basis (the governance document or decision).');
      const sources = (body.identifierSources ?? cur.identifierSources).filter(s => (s.kind === 'attribute' && ['Tag', 'Name'].includes(s.name)) || (s.kind === 'property' && s.pset && s.name)).slice(0, 8);
      eq(store).saveItem('settings', 'project', 'approved', { precedence, precedenceBasis: body.basis ?? cur.precedenceBasis ?? null, identifierSources: sources }, by(req));
      eq(store).audit('settings', 'project', { by: by(req), detail: { precedence, identifierSources: sources }, note: body.basis ?? null });
      sendJson(res, 200, settingsOf(store));
      return true;
    }
    if (method === 'GET' && sub === '/history') {
      sendJson(res, 200, { versions: eq(store).documents().filter(d => rights || !d.restricted).map(d => ({ docId: d.docId, fileName: d.fileName, version: d.version, versionNumber: d.versionNumber, current: d.current, processedAt: d.processedAt, records: d.records?.length ?? 0, changes: d.changes ?? null })) });
      return true;
    }
    if (method === 'GET' && sub === '/audit') { sendJson(res, 200, { audit: rights ? eq(store).auditTrail() : eq(store).auditTrail().map(({ detail, ...a }) => a) }); return true; }
    throw new ApsError('NOT_FOUND', 404, 'Unknown equipment route.');
  }

  /** For staleness: the schedules' engine version, and whether ACC holds a newer schedule version that is not read yet. */
  function latest(project) {
    const store = root.forProject(project.id);
    const unread = (documentSource(project) ?? []).filter(d => READABLE.test(d.name) && eq(store).documents().some(x => x.docId === d.itemId) && !eq(store).documents().some(x => x.docId === d.itemId && x.version === d.versionId));
    return engineModels(project, store).map(mm => ({ code: mm.code, versionId: unread.length ? `${mm.versionId}+unread:${unread.map(u => u.versionId).join(',')}` : mm.versionId, kind: 'schedule', converted: !unread.length, unread: unread.map(u => `${u.name} V${u.versionNumber}`) }));
  }
  return { handle, engineModels, latest, gapsFor: (project, requirements, rights) => gaps(project, root.forProject(project.id), requirements, rights),
    /** Read-only views for Ask the Twin (Phase 5.2): the same register and profile the Equipment screen shows. */
    registerFor: (project, requirements, rights) => register(project, root.forProject(project.id), rights, requirements),
    profileFor: (project, key, requirements, rights) => profile(project, root.forProject(project.id), key, rights, requirements), setProvider: p => { providerInfo = { provider: p, label: p ? p.name ?? 'injected' : 'off' }; }, process };
}
