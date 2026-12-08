/**
 * /api/project-intelligence/intel/requirements/* — Requirement Intelligence (Phase 2.5.1), project-scoped.
 *
 *   GET  /documents                      requirement source documents (processed) and candidates in the project's ACC
 *   POST /extract        {itemIds?, ai?} read the candidates (or the named ACC files) and extract requirements   (rights)
 *   POST /upload         {fileName, contentBase64, docId?, versionNumber?, restricted?, ai?}                     (rights)
 *   PUT  /documents/DOC  {restricted}                                                                            (rights)
 *   GET  /list                           current requirements (+ conflicts, version changes); restricted evidence hidden
 *   PUT  /requirements/ID {reviewStatus: confirmed|rejected|not_applicable, note}                                (rights)
 *   GET  /catalogue                      the models' classes and properties (coverage, samples, types, units)
 *   GET  /metadata · POST /metadata {codes?} · DELETE /metadata/CODE   metadata extraction state / start / cancel (rights)
 *   GET  /mappings · POST /mappings/suggest {label, entities} · PUT /mappings/ID {label, sources, note}          (rights)
 *   GET  /rules                          every rule with its versions
 *   POST /rules {rule, requirementId?} · POST /rules/draft {requirementId} (AI) · PUT /rules/ID {rule}           (rights)
 *   POST /rules/ID/submit | approve | reject {note}                                                             (rights)
 *   POST /rules/ID/preview               a NON-authoritative execution of the current version (any status)       (rights)
 *   POST /runs           {ruleIds?}      execute approved rules on the current model versions (cached by key)   (rights)
 *   GET  /results                        latest authoritative result per approved rule, with staleness
 *   GET  /runs · GET /runs/RUN/results?result=fail                       history; element results
 *   GET  /export · GET /audit                                                                                    (export: rights)
 * Rules execute only through the allowlisted engine (rules.mjs). AI drafts are stored as drafts; nothing AI returns is
 * approved or executed as code. Only approved rules give authoritative results.
 */
import { createHash } from 'node:crypto';
import { ApsError } from '../../../../shared/server/aps/oauth.mjs';
import { parseDocument } from '../knowledge/parse.mjs';
import { knowledgeProviderFromEnv, replyJson } from '../knowledge/ai.mjs';
import { conflicts, extractRequirements } from './extract.mjs';
import { RuleError, executeRule, needsMetadata, ruleTargets, validateRule } from './rules.mjs';
import { buildCatalogue, catalogueForDrafting, suggestMappings } from './catalogue.mjs';
import { checkDraft, draftCacheKey, draftRequest } from './draft.mjs';

const sha = s => createHash('sha256').update(s).digest('hex');
const READABLE = /\.(pdf|docx|xlsx|csv|txt|md)$/i;
const ACTIVE = ['approved', 'requires_revalidation'];
const REVIEW = ['confirmed', 'rejected', 'not_applicable', 'unreviewed'];
/** Open conflicts: a requirement a reviewer set aside (rejected / not applicable) no longer takes part. */
const openConflicts = reqs => conflicts(reqs.filter(r => !['rejected', 'not_applicable'].includes(r.reviewStatus)));
const CAPABILITY = ['automatic', 'after_property_mapping', 'after_applicability_clarification', 'requires_additional_model_data', 'specialised_capability', 'manual_review', 'not_applicable_to_models', 'unsupported'];

export function createRequirementRoutes({ root, requireConfigure, canConfigure, actor, env = process.env, provider: injected = undefined, models: modelSource, documents: documentSource, readAccFile, equipment = null }) {
  // Equipment schedules (Phase 2.5.2) are a second validation target: their records reach the same engine as "models".
  let equipmentSource = equipment;
  let providerInfo = injected !== undefined ? { provider: injected, label: injected ? injected.name ?? 'injected' : 'off' } : null;
  const ai = () => (providerInfo ??= knowledgeProviderFromEnv(env)).provider;
  const aiLabel = () => (providerInfo ??= knowledgeProviderFromEnv(env)).label;
  const by = req => { const r = canConfigure(req); return `${actor(req)} (${r.basis ?? 'no rights'})`; };

  // ---------------------------------------------------------------- model data
  function modelData(project, { withMetadata = true } = {}) {
    return (modelSource.list(project) ?? []).map(m => ({ code: m.code, discipline: m.discipline, versionId: m.versionId, versionNumber: m.versionNumber, key: m.key,
      elements: modelSource.elements(project, m.key) ?? [], metadata: withMetadata ? modelSource.metadata(project, m.key) : null }));
  }

  /** The property catalogue of the project's models, kept per model version and metadata extraction (it is rebuilt when either changes). */
  const catalogues = new Map();
  function catalogueOf(project) {
    const data = modelData(project);
    const key = `${project.id}|${data.map(m => `${m.code}:${m.key}:${m.elements.length}:${m.metadata ? `${m.metadata.metadataVersion}:${m.metadata.elementCount}:${m.metadata.durationMs}` : '-'}`).join(',')}`;
    if (!catalogues.has(key)) { catalogues.set(key, buildCatalogue(data)); while (catalogues.size > 8) catalogues.delete(catalogues.keys().next().value); }
    return catalogues.get(key);
  }

  // ---------------------------------------------------------------- requirements
  const rq = store => store.requirements;
  function current(store) { return rq(store).requirements().filter(r => r.current); }
  async function ingest(project, store, { bytes, fileName, docId, version, versionNumber, restricted = false, source }, req, { useAi = false } = {}) {
    const parsed = await parseDocument(bytes, fileName);
    const classes = new Set(modelData(project, { withMetadata: false }).flatMap(m => m.elements.map(e => e.ifcClass)));
    const extracted = extractRequirements(parsed, { docId, version, fileName, restricted }, { availableClasses: classes.size ? classes : null });
    const aiNote = useAi ? (ai() ? 'AI structuring is not needed for the deterministic statements; AI drafting runs per requirement' : `AI unavailable (${aiLabel()}): deterministic extraction only`) : null;
    const existing = rq(store).requirements().filter(r => r.docId === docId);
    const changes = { added: [], changed: [], unchanged: [], removed: [] };
    for (const r of extracted) {
      const prev = existing.filter(x => x.id === r.id).sort((a, b) => b.rev - a.rev)[0];
      const data = { ...r, reviewStatus: prev?.textHash === r.textHash ? prev.reviewStatus ?? 'unreviewed' : 'unreviewed', source };
      if (!prev) { rq(store).addRequirement(r.id, 1, data); changes.added.push(r.id); continue; }
      if (prev.textHash === r.textHash && prev.current) { changes.unchanged.push(r.id); continue; }
      rq(store).addRequirement(r.id, prev.rev + 1, { ...data, previousText: prev.text, changedFromVersion: prev.docVersion });
      changes.changed.push(r.id);
      // Approved rules of a changed requirement keep their approved version, flagged for revalidation.
      for (const rule of activeRules(store).filter(x => x.requirementId === r.id)) {
        rq(store).setRuleStatus(rule.id, rule.version, 'requires_revalidation', 'system', `Requirement ${r.id} changed in ${fileName} ${version}`);
        rq(store).audit('requires_revalidation', `${rule.id} v${rule.version}`, { by: 'system', detail: { requirement: r.id, from: prev.text, to: r.text } });
      }
    }
    for (const prev of existing.filter(x => x.current && !extracted.some(r => r.id === x.id))) { rq(store).retireRequirement(prev.id); changes.removed.push(prev.id); }
    rq(store).saveDocument(docId, version, { fileName, versionNumber, restricted, source, statements: extracted.length, mandatory: extracted.filter(r => r.statementType === 'mandatory').length, changes, aiNote, processedAt: new Date().toISOString() });
    rq(store).audit('extract', docId, { by: by(req), detail: { fileName, version, counts: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.length])) } });
    return { docId, fileName, version, statements: extracted.length, mandatory: extracted.filter(r => r.statementType === 'mandatory').length, changes, aiNote };
  }

  // ---------------------------------------------------------------- rules
  const rulesAll = store => rq(store).rules();
  const latest = (store, id) => rulesAll(store).filter(r => r.id === id).sort((a, b) => b.version - a.version)[0] ?? null;
  function activeRules(store) {
    const byId = new Map();
    for (const r of rulesAll(store).filter(x => ACTIVE.includes(x.status))) if (!byId.has(r.id) || byId.get(r.id).version < r.version) byId.set(r.id, r);
    return [...byId.values()];
  }
  const nextRuleId = store => { const n = Math.max(0, ...rulesAll(store).map(r => Number(/^RL-(\d+)$/.exec(r.id)?.[1] ?? 0))) + 1; return `RL-${String(n).padStart(3, '0')}`; };
  const ruleData = r => ({ schema: r.schema, title: r.title, requirementId: r.requirementId, severity: r.severity, scope: r.scope, select: r.select, checks: r.checks, clarifications: r.clarifications ?? [], notes: r.notes ?? null, origin: r.origin ?? null });
  function saveNewOrEdit(store, req, id, input, origin) {
    let rule;
    try { rule = validateRule(input); } catch (error) { if (error instanceof RuleError) throw new ApsError('INVALID_RULE', 400, `Rule refused: ${error.message}`); throw error; }
    const prev = id ? latest(store, id) : null;
    if (id && !prev) throw new ApsError('NOT_FOUND', 404, `No rule ${id}.`);
    const data = { ...rule, origin: origin ?? prev?.origin ?? 'manual' };
    if (prev && ['draft', 'pending_review', 'rejected'].includes(prev.status)) {
      rq(store).updateRuleData(prev.id, prev.version, data); rq(store).setRuleStatus(prev.id, prev.version, 'draft', by(req), 'edited');
      rq(store).audit('edit', `${prev.id} v${prev.version}`, { by: by(req) });
      return latest(store, prev.id);
    }
    const ruleId = prev?.id ?? nextRuleId(store), version = (prev?.version ?? 0) + 1;
    rq(store).addRule(ruleId, version, 'draft', data, by(req));
    rq(store).audit(prev ? 'new_version' : 'create', `${ruleId} v${version}`, { by: by(req), detail: { origin: data.origin } });
    return latest(store, ruleId);
  }

  // ---------------------------------------------------------------- execution
  const mappingsOf = store => Object.fromEntries(rq(store).mappings().map(m => [m.id, m]));
  function runKey(rule, models, mappings) {
    const used = ruleTargets(rule).filter(t => t.kind === 'mapping').map(t => mappings[t.mapping] ?? null);
    return sha(JSON.stringify([rule.id, rule.version, ruleData(rule), models.map(m => [m.code, m.versionId, m.metadata?.metadataVersion ?? 0]), used])).slice(0, 32);
  }
  function execute(project, store, rule, { authoritative, req }) {
    const models = rule.select.target === 'equipment' ? (equipmentSource?.models(project) ?? []) : modelData(project, { withMetadata: true });
    const mappings = mappingsOf(store);
    const key = runKey(rule, models, mappings);
    if (authoritative) { const cached = rq(store).runByKey(key, true); if (cached) return { ...cached, cached: true }; }
    const started = Date.now(), mem = process.memoryUsage().heapUsed;
    const out = executeRule(rule, models, { mappings });
    const runId = `RUN-${Date.now().toString(36)}-${sha(key + Math.random()).slice(0, 6)}`;
    const requirement = current(store).find(r => r.id === rule.requirementId) ?? null;
    const run = { runId, ruleId: rule.id, ruleVersion: rule.version, ruleTitle: rule.title, ruleStatus: rule.status, cacheKey: key, authoritative, status: out.status, totals: out.totals, perModel: out.perModel,
      metadataMissing: out.metadataMissing, requirement: requirement ? { id: requirement.id, text: requirement.text, fileName: requirement.fileName, location: requirement.location, restricted: requirement.restricted } : null,
      executedBy: req ? by(req) : 'system', durationMs: Date.now() - started, heapDeltaMb: Math.round((process.memoryUsage().heapUsed - mem) / 1e5) / 10, elementsScanned: models.reduce((s, m) => s + m.elements.length, 0) };
    rq(store).saveRun(run, out.results);
    rq(store).audit(authoritative ? 'run' : 'preview', `${rule.id} v${rule.version}`, { by: run.executedBy, detail: { runId, status: out.status, totals: out.totals } });
    return run;
  }
  function staleness(project, store, run) {
    const now = new Map([...(modelSource.latest?.(project) ?? modelSource.list(project) ?? []), ...(equipmentSource?.latest(project) ?? [])].map(m => [m.code, m]));
    const reasons = [];
    for (const p of run.perModel ?? []) {
      const n = now.get(p.code);
      if (n?.versionId && n.versionId !== p.versionId) reasons.push(n.kind === 'schedule' ? (n.converted === false ? `a newer schedule version is in ACC, not read yet (${(n.unread ?? []).join(', ')})` : 'the equipment schedules changed (a new version, a changed column mapping or a confirmed link)') : `model ${p.code} has a newer version${n.versionNumber ? ` (V${n.versionNumber})` : ''}${n.converted === false ? ' in ACC, not processed yet' : ''}`);
    }
    const active = activeRules(store).find(r => r.id === run.ruleId);
    if (!active) reasons.push('the rule is no longer approved');
    else if (active.version !== run.ruleVersion) reasons.push(`rule version ${active.version} is now approved`);
    else if (active.status === 'requires_revalidation') reasons.push('the source requirement changed: the rule needs revalidation');
    return reasons;
  }
  function latestResults(project, store) {
    const runs = rq(store).runs().filter(r => r.authoritative);
    return activeRules(store).map(rule => {
      const run = runs.filter(r => r.ruleId === rule.id).at(-1) ?? null;
      return { rule: { id: rule.id, version: rule.version, title: rule.title, status: rule.status, requirementId: rule.requirementId, severity: rule.severity }, run, stale: run ? staleness(project, store, run) : [] };
    });
  }

  /** Approved-rule findings as Model Audit records for the existing intelligence (readiness only via validated prerequisite links). */
  function derived(project, store) {
    const out = [];
    for (const { rule, run, stale } of latestResults(project, store)) {
      if (!run) continue;
      const req = run.requirement;
      for (const p of run.perModel.filter(x => x.applicable > 0)) {
        const fails = rq(store).results(run.runId, 'fail').filter(r => r.code === p.code);
        out.push({ kind: 'auditFinding', id: `VF-${rule.id}-${p.code}`, requirementId: rule.requirementId ?? rule.id, model: p.code, revision: `V${p.versionNumber ?? '?'}`,
          description: `${rule.title}: ${p.failed} of ${p.applicable} applicable elements fail${p.insufficient ? `, ${p.insufficient} insufficient evidence` : ''}${stale.length ? ` (stale: ${stale.join('; ')})` : ''}`,
          status: p.failed || p.insufficient ? 'Open' : 'Cleared', checkTool: 'SuperDNA rule engine (pi-rule/1)', owner: req?.responsibleRole ?? 'Not established', requirementSource: req?.fileName ?? null, sourcePage: req?.location ?? null,
          elementTypes: rule.id, applicable: p.applicable, passing: p.passed, failing: p.failed, affectedGlobalIds: fails.slice(0, 50).map(f => f.globalId), expected: fails[0]?.expected ?? null, actual: fails[0]?.reason ?? null,
          checkResult: p.failed ? 'Fail' : p.insufficient ? 'Manual review' : 'Pass', modelVersionId: p.versionId, sourceRefs: `Rule ${rule.id} v${rule.version} · run ${run.runId}`,
          _meta: { provenance: 'COMPUTED_FINDING', register: 'validation', fileName: 'Requirement Intelligence (approved rule)', row: null, importedAt: run.at ?? null } });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- HTTP
  async function handle(req, res, path, url, method, project, sendJson, readBody) {
    if (!path.startsWith('/intel/requirements/')) return false;
    const store = root.forProject(project.id);
    const rights = canConfigure(req).ok;
    const sub = path.slice('/intel/requirements'.length);
    const hide = r => (!rights && r.restricted ? { id: r.id, restricted: true, statementType: r.statementType, capability: r.capability, title: 'Restricted requirement', text: null, excerpt: null, fileName: null, location: null } : r);
    let m;
    if (method === 'GET' && sub === '/documents') {
      const docs = rq(store).documents().filter(d => rights || !d.restricted);
      const done = new Set(docs.map(d => `${d.docId}|${d.version}`));
      const candidates = (documentSource(project) ?? []).filter(d => READABLE.test(d.name)).map(d => ({ ...d, processed: done.has(`${d.itemId}|${d.versionId}`) }));
      sendJson(res, 200, { documents: docs, candidates, ai: aiLabel(), canEdit: rights });
      return true;
    }
    if (method === 'POST' && sub === '/extract') {
      requireConfigure(req);
      const body = await readBody(req, 8192);
      const wanted = Array.isArray(body.itemIds) ? new Set(body.itemIds) : null;
      const out = [];
      for (const d of (documentSource(project) ?? []).filter(x => READABLE.test(x.name) && (wanted ? wanted.has(x.itemId) : x.suggested !== false))) {
        try { const bytes = await readAccFile(req, d.itemId, d.versionId, project); out.push(await ingest(project, store, { bytes, fileName: d.name, docId: d.itemId, version: d.versionId, versionNumber: d.versionNumber, restricted: Boolean(d.restricted), source: 'acc' }, req, { useAi: Boolean(body.ai) })); }
        catch (error) { out.push({ fileName: d.name, failed: error.message }); }
      }
      sendJson(res, 200, { results: out });
      return true;
    }
    if (method === 'POST' && sub === '/upload') {
      requireConfigure(req);
      const body = await readBody(req, 12_000_000);
      if (!body.fileName || !body.contentBase64) throw new ApsError('FILE_REQUIRED', 400, 'fileName and contentBase64 are required.');
      const n = Number(body.versionNumber ?? 1);
      sendJson(res, 200, await ingest(project, store, { bytes: Buffer.from(String(body.contentBase64), 'base64'), fileName: String(body.fileName).slice(0, 200), docId: String(body.docId ?? `upload:${body.fileName}`), version: `upload-v${n}`, versionNumber: n, restricted: Boolean(body.restricted), source: 'upload' }, req, { useAi: Boolean(body.ai) }));
      return true;
    }
    if (method === 'PUT' && (m = /^\/documents\/(.+)$/.exec(sub))) {
      requireConfigure(req);
      const body = await readBody(req, 4096);
      const docId = decodeURIComponent(m[1]);
      const doc = rq(store).documents().find(d => d.docId === docId && d.current);
      if (!doc) throw new ApsError('NOT_FOUND', 404, 'No such requirement document.');
      const { docId: _d, version, current: _c, at: _a, ...data } = doc;
      rq(store).saveDocument(docId, version, { ...data, restricted: Boolean(body.restricted) });
      for (const r of current(store).filter(x => x.docId === docId)) rq(store).updateRequirement(r.id, r.rev, { ...r, restricted: Boolean(body.restricted) });
      rq(store).audit('restrict', docId, { by: by(req), detail: { restricted: Boolean(body.restricted) } });
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (method === 'GET' && sub === '/list') {
      const reqs = current(store);
      const rules = rulesAll(store);
      const list = reqs.map(r => ({ ...hide(r), rules: [...new Set(rules.filter(x => x.requirementId === r.id).map(x => x.id))].map(id => { const l = latest(store, id); return { id, version: l.version, status: l.status }; }) }));
      const changed = rq(store).requirements().filter(r => r.current && r.previousText).map(r => (rights || !r.restricted ? { id: r.id, from: r.previousText, to: r.text, fileName: r.fileName } : { id: r.id, restricted: true }));
      sendJson(res, 200, { requirements: list, conflicts: openConflicts(reqs).map(c => { const hidden = !rights && c.requirements.some(x => reqs.find(r => r.id === x.id)?.restricted); return { ...c, note: hidden ? 'Conflicting values (details are in a restricted document).' : c.note, requirements: c.requirements.map(x => (rights || !reqs.find(r => r.id === x.id)?.restricted ? x : { id: x.id, restricted: true })) }; }), changed, canEdit: rights });
      return true;
    }
    if (method === 'PUT' && (m = /^\/requirements\/([A-Za-z0-9_-]+)$/.exec(sub))) {
      requireConfigure(req);
      const body = await readBody(req, 4096);
      if (body.reviewStatus !== undefined && !REVIEW.includes(body.reviewStatus)) throw new ApsError('INVALID', 400, `reviewStatus is one of ${REVIEW.join(', ')}.`);
      if (body.capability !== undefined && !CAPABILITY.includes(body.capability)) throw new ApsError('INVALID', 400, `capability is one of ${CAPABILITY.join(', ')}.`);
      if (body.reviewStatus === undefined && body.capability === undefined) throw new ApsError('INVALID', 400, 'Give a reviewStatus or a capability.');
      if (body.capability !== undefined && !String(body.note ?? '').trim()) throw new ApsError('INVALID', 400, 'Changing the validation capability needs a note (the basis).');
      const r = current(store).find(x => x.id === m[1]);
      if (!r) throw new ApsError('NOT_FOUND', 404, 'No such requirement.');
      if (body.capability !== undefined && r.statementType !== 'mandatory') throw new ApsError('INVALID', 400, 'Only a mandatory requirement has a validation capability.');
      const next = { ...r, ...(body.reviewStatus !== undefined ? { reviewStatus: body.reviewStatus, reviewNote: body.note ?? null, reviewedBy: by(req) } : {}),
        ...(body.capability !== undefined ? { capability: body.capability, capabilityBasis: `set in review by ${by(req)}: ${String(body.note).slice(0, 500)}` } : {}) };
      rq(store).updateRequirement(r.id, r.rev, next);
      rq(store).audit('review_requirement', r.id, { by: by(req), detail: { reviewStatus: body.reviewStatus ?? null, ...(body.capability !== undefined ? { capability: { from: r.capability, to: body.capability } } : {}) }, note: body.note ?? null });
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (method === 'GET' && sub === '/catalogue') { sendJson(res, 200, catalogueOf(project)); return true; }
    if (method === 'GET' && sub === '/metadata') { sendJson(res, 200, { models: modelSource.metadataState(project) }); return true; }
    if (method === 'POST' && sub === '/metadata') {
      requireConfigure(req);
      const body = await readBody(req, 4096);
      const started = [];
      for (const s of modelSource.metadataState(project)) if ((!body.codes || body.codes.includes(s.code)) && s.state !== 'ready' && s.state !== 'running') { modelSource.startMetadata(project, s.code); started.push(s.code); }
      rq(store).audit('metadata', started.join(', ') || '-', { by: by(req) });
      sendJson(res, 202, { started, models: modelSource.metadataState(project) });
      return true;
    }
    if (method === 'DELETE' && (m = /^\/metadata\/([A-Za-z0-9_-]+)$/.exec(sub))) { requireConfigure(req); sendJson(res, 200, { cancelled: modelSource.cancelMetadata(project, m[1]) }); return true; }
    if (method === 'GET' && sub === '/mappings') { sendJson(res, 200, { mappings: rq(store).mappings() }); return true; }
    if (method === 'POST' && sub === '/mappings/suggest') {
      const body = await readBody(req, 4096);
      sendJson(res, 200, suggestMappings(catalogueOf(project), { label: String(body.label ?? '').slice(0, 80), entities: (body.entities ?? []).map(String).slice(0, 20) }));
      return true;
    }
    if (method === 'PUT' && (m = /^\/mappings\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})$/.exec(sub))) {
      requireConfigure(req);
      const body = await readBody(req, 16_384);
      const label = String(body.label ?? '').trim().slice(0, 80);
      const sources = Array.isArray(body.sources) ? body.sources.slice(0, 20) : [];
      if (!label || !sources.length) throw new ApsError('INVALID_MAPPING', 400, 'A mapping needs a label and at least one source.');
      const clean = sources.map(s => {
        let t;
        try { t = validateRule({ title: 'm', select: { entities: ['*'] }, checks: [{ target: s.target, operator: 'exists' }] }).checks[0].target; } catch (error) { throw new ApsError('INVALID_MAPPING', 400, `Mapping source refused: ${error.message}`); }
        if (t.kind !== 'property' && t.kind !== 'attribute') throw new ApsError('INVALID_MAPPING', 400, 'A mapping source is a property or an IFC attribute.');
        if (/globalid/i.test(t.name ?? '')) throw new ApsError('INVALID_MAPPING', 400, 'GlobalId is not a client identifier and cannot be mapped.');
        return { models: (s.models ?? []).map(String).slice(0, 40), target: t };
      });
      // Evidence: coverage of each source on the models it applies to, at the time it was confirmed.
      const cat = catalogueOf(project);
      const evidence = clean.map(s => ({ ...s, coverage: cat.models.filter(mm => !s.models.length || s.models.includes(mm.code)).map(mm => ({ model: mm.code, elements: s.target.kind === 'attribute' ? mm.attributes[s.target.name]?.count ?? 0 : mm.properties.filter(p => p.pset === s.target.pset && p.name === s.target.name && (s.target.level === 'any' || p.level === s.target.level || p.level === 'any')).reduce((x, p) => x + p.count, 0) })) }));
      rq(store).saveMapping(m[1], { label, sources: clean, evidence, note: body.note ?? null, confirmed: true }, by(req));
      rq(store).audit('mapping', m[1], { by: by(req), detail: { label, sources: clean }, note: body.note ?? null });
      // Rules using this mapping: their earlier results no longer match the cache key (results re-run on demand).
      sendJson(res, 200, { mapping: rq(store).mappings().find(x => x.id === m[1]) });
      return true;
    }
    if (method === 'GET' && sub === '/rules') {
      const all = rulesAll(store);
      const ids = [...new Set(all.map(r => r.id))];
      sendJson(res, 200, { rules: ids.map(id => ({ id, versions: all.filter(r => r.id === id).sort((a, b) => b.version - a.version) })), mappings: rq(store).mappings(), canEdit: rights, ai: aiLabel() });
      return true;
    }
    if (method === 'POST' && sub === '/rules') {
      requireConfigure(req);
      const body = await readBody(req, 32_768);
      sendJson(res, 201, { rule: saveNewOrEdit(store, req, null, { ...(body.rule ?? {}), requirementId: body.requirementId ?? body.rule?.requirementId ?? null }, 'manual') });
      return true;
    }
    if (method === 'POST' && sub === '/rules/draft') {
      requireConfigure(req);
      const body = await readBody(req, 4096);
      const r = current(store).find(x => x.id === body.requirementId);
      if (!r) throw new ApsError('NOT_FOUND', 404, 'No such requirement.');
      if (r.statementType !== 'mandatory') throw new ApsError('NOT_A_REQUIREMENT', 409, `This statement is a ${r.statementType}, not a mandatory requirement.`);
      const provider = ai();
      if (!provider) throw new ApsError('AI_UNAVAILABLE', 503, `AI drafting is not available (${aiLabel()}). Create the rule by hand; approved rules keep running.`);
      const cat = catalogueForDrafting(catalogueOf(project), r.entities);
      const mappings = rq(store).mappings();
      const request = draftRequest(r, cat, mappings);
      let answer;
      try { answer = replyJson(await provider.complete(request)); } catch (error) {
        rq(store).audit('draft_failed', r.id, { by: by(req), detail: { error: String(error.message).slice(0, 200) } });
        throw new ApsError('AI_FAILED', 502, `AI drafting failed: ${String(error.message).slice(0, 160)}. Nothing was changed; create the rule by hand or retry.`);
      }
      const checked = checkDraft(answer, r, cat, mappings);
      // An invalid proposal says nothing about the requirement: its capability is kept. A valid draft or a reasoned decline updates it.
      if (checked.ok || checked.declined) rq(store).updateRequirement(r.id, r.rev, { ...r, capability: checked.capability, capabilityBasis: checked.ok ? `from the AI draft, checked against the model catalogue${checked.clarifications.length ? `; ${checked.clarifications.length} open question(s) to resolve in review` : ''}` : checked.reasons.join('; ') });
      if (!checked.ok) {
        rq(store).audit('draft_rejected', r.id, { by: by(req), detail: { reasons: checked.reasons, capability: checked.capability, model: provider.model ?? null } });
        sendJson(res, 200, { drafted: false, capability: checked.capability, reasons: checked.reasons, clarifications: checked.clarifications });
        return true;
      }
      const rule = saveNewOrEdit(store, req, null, checked.rule, `ai:${provider.model ?? 'model'}`);
      sendJson(res, 201, { drafted: true, rule, clarifications: checked.clarifications, capability: checked.capability, cacheKey: draftCacheKey(provider.model ?? '', request) });
      return true;
    }
    if ((m = /^\/rules\/(RL-\d{3,})(?:\/(submit|approve|reject|preview))?$/.exec(sub))) {
      const id = m[1], action = m[2];
      const rule = latest(store, id);
      if (!rule) throw new ApsError('NOT_FOUND', 404, `No rule ${id}.`);
      if (method === 'PUT' && !action) {
        requireConfigure(req); const body = await readBody(req, 65_536);
        const saved = saveNewOrEdit(store, req, id, { ...(body.rule ?? {}), requirementId: body.rule?.requirementId ?? rule.requirementId });
        // How the reviewer answered each open question is kept in the audit trail ({question, resolution} pairs).
        const resolutions = (Array.isArray(body.resolutions) ? body.resolutions : []).slice(0, 20).map(x => ({ question: String(x?.question ?? '').slice(0, 1000), resolution: String(x?.resolution ?? '').slice(0, 2000) })).filter(x => x.question && x.resolution);
        if (resolutions.length) rq(store).audit('clarifications_resolved', `${saved.id} v${saved.version}`, { by: by(req), detail: { resolutions } });
        sendJson(res, 200, { rule: saved }); return true;
      }
      if (method !== 'POST' || !action) throw new ApsError('NOT_FOUND', 404, 'Unknown rule route.');
      requireConfigure(req);
      const body = await readBody(req, 8192);
      if (action === 'preview') {
        const run = execute(project, store, rule, { authoritative: false, req });
        sendJson(res, 200, { preview: true, notice: 'Preview only: not an official compliance result (the rule is not approved or this is not its approved version).', run, sample: rq(store).results(run.runId).filter(x => x.result !== 'not_applicable').slice(0, 50) });
        return true;
      }
      if (action === 'submit') { if (rule.status !== 'draft') throw new ApsError('INVALID_STATE', 409, `Only a draft can be submitted (this is ${rule.status}).`); rq(store).setRuleStatus(id, rule.version, 'pending_review', by(req), body.note ?? null); rq(store).audit('submit', `${id} v${rule.version}`, { by: by(req) }); }
      if (action === 'reject') { if (!['draft', 'pending_review'].includes(rule.status)) throw new ApsError('INVALID_STATE', 409, `A ${rule.status} rule cannot be rejected.`); rq(store).setRuleStatus(id, rule.version, 'rejected', by(req), body.note ?? null); rq(store).audit('reject', `${id} v${rule.version}`, { by: by(req), note: body.note ?? null }); }
      if (action === 'approve') {
        if (!['draft', 'pending_review'].includes(rule.status)) throw new ApsError('INVALID_STATE', 409, `A ${rule.status} rule cannot be approved; edit it to create a new version.`);
        if (rule.clarifications?.length) throw new ApsError('CLARIFICATION_REQUIRED', 409, `Resolve the open questions first: ${rule.clarifications.join(' ')}`);
        const clash = rule.requirementId && openConflicts(current(store)).find(c => c.requirements.some(x => x.id === rule.requirementId));
        if (clash) throw new ApsError('CONFLICT_UNRESOLVED', 409, `The requirement conflicts with ${clash.requirements.filter(x => x.id !== rule.requirementId).map(x => x.id).join(', ')} (${clash.note}) Decide which requirement applies (mark the other not applicable or rejected) before approving.`);
        try { validateRule(rule); } catch (error) { throw new ApsError('INVALID_RULE', 400, error.message); }
        const maps = mappingsOf(store);
        const missing = ruleTargets(rule).filter(t => t.kind === 'mapping' && !maps[t.mapping]?.confirmed).map(t => t.mapping);
        if (missing.length) throw new ApsError('MAPPING_REQUIRED', 409, `Confirm the property mapping(s) first: ${missing.join(', ')}.`);
        for (const old of rulesAll(store).filter(x => x.id === id && ACTIVE.includes(x.status) && x.version !== rule.version)) rq(store).setRuleStatus(id, old.version, 'superseded', by(req), `superseded by v${rule.version}`);
        rq(store).setRuleStatus(id, rule.version, 'approved', by(req), body.note ?? null);
        rq(store).audit('approve', `${id} v${rule.version}`, { by: by(req), note: body.note ?? null });
      }
      sendJson(res, 200, { rule: latest(store, id) });
      return true;
    }
    if (method === 'POST' && sub === '/runs') {
      requireConfigure(req);
      const body = await readBody(req, 8192);
      const rules = activeRules(store).filter(r => !body.ruleIds || body.ruleIds.includes(r.id));
      const started = Date.now();
      const runs = rules.map(rule => execute(project, store, rule, { authoritative: true, req }));
      sendJson(res, 200, { runs: runs.map(r => ({ runId: r.runId, ruleId: r.ruleId, ruleVersion: r.ruleVersion, status: r.status, totals: r.totals, cached: Boolean(r.cached), durationMs: r.durationMs, metadataMissing: r.metadataMissing })), durationMs: Date.now() - started });
      return true;
    }
    if (method === 'GET' && sub === '/results') {
      const list = latestResults(project, store);
      const reqs = current(store);
      sendJson(res, 200, { results: list.map(x => ({ ...x, run: x.run && (rights || !x.run.requirement?.restricted ? x.run : { ...x.run, requirement: { id: x.run.requirement.id, restricted: true } }) })),
        manualReview: reqs.filter(r => r.statementType === 'mandatory' && ['manual_review', 'specialised_capability', 'requires_additional_model_data', 'unsupported', 'not_applicable_to_models'].includes(r.capability)).map(hide),
        conflicts: rights ? openConflicts(reqs) : openConflicts(reqs).map(c => ({ note: c.requirements.some(x => reqs.find(r => r.id === x.id)?.restricted) ? 'Conflicting values (details are in a restricted document).' : c.note, requirements: c.requirements.map(x => ({ id: x.id })) })),
        metadata: modelSource.metadataState(project) });
      return true;
    }
    if (method === 'GET' && sub === '/runs') {
      const runs = rq(store).runs();
      const withDiff = runs.map((r, i) => { const prev = runs.slice(0, i).reverse().find(x => x.ruleId === r.ruleId && x.authoritative === r.authoritative); return { ...r, requirement: r.requirement && (rights || !r.requirement.restricted ? r.requirement : { id: r.requirement.id, restricted: true }),
        change: prev ? { previousRun: prev.runId, failed: r.totals.failed - prev.totals.failed, passed: r.totals.passed - prev.totals.passed, models: r.perModel.map(p => `${p.code} V${p.versionNumber}`).join(', '), previousModels: prev.perModel.map(p => `${p.code} V${p.versionNumber}`).join(', ') } : null }; });
      sendJson(res, 200, { runs: withDiff.reverse() });
      return true;
    }
    if (method === 'GET' && (m = /^\/runs\/([A-Za-z0-9-]+)\/results$/.exec(sub))) {
      const run = rq(store).runs().find(r => r.runId === m[1]);
      if (!run) throw new ApsError('NOT_FOUND', 404, 'No such run in this project.');
      const result = url.searchParams.get('result');
      sendJson(res, 200, { run, results: rq(store).results(m[1], ['pass', 'fail', 'insufficient', 'not_applicable', 'error'].includes(result) ? result : null).slice(0, 5000) });
      return true;
    }
    if (method === 'GET' && sub === '/export') {
      requireConfigure(req);
      sendJson(res, 200, { project: project.id, exportedAt: new Date().toISOString(), requirements: current(store), rules: rulesAll(store), mappings: rq(store).mappings(), runs: rq(store).runs(), audit: rq(store).auditTrail() });
      return true;
    }
    if (method === 'GET' && sub === '/audit') { sendJson(res, 200, { audit: rq(store).auditTrail() }); return true; }
    throw new ApsError('NOT_FOUND', 404, `Unknown requirements route ${method} ${sub}.`);
  }

  /** Replaces the drafting model (tests; or a server that switches providers). */
  const setProvider = p => { providerInfo = { provider: p, label: p ? p.name ?? 'injected' : 'off' }; };
  return { handle, derived, execute, activeRules, latestResults, needsMetadata, setProvider, setEquipment: e => { equipmentSource = e; } };
}
