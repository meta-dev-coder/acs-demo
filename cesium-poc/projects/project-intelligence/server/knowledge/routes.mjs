/**
 * /api/project-intelligence/intel/knowledge/* (Phase 2.3) — Project Knowledge for the active project.
 *
 *   GET  /knowledge/documents                    processed documents and ACC candidates not yet processed
 *   POST /knowledge/sync                         {ai?} process the ACC candidates (new versions only; cached)
 *   POST /knowledge/documents/DOC/reprocess      {ai?}
 *   POST /knowledge/upload                       {fileName, contentBase64, docId?, versionNumber?, ai?} a local (test) document
 *   GET  /knowledge/summary                      counts, conflicts, version changes, AI status
 *   GET  /knowledge/organisation                 teams, people, roles, reporting lines, matrices, escalation rules
 *   GET  /knowledge/roles/ROLE                   one role's responsibilities, information flows, people
 *   GET  /knowledge/dependencies?node=ID         focused upstream / downstream graph with evidence
 *   GET  /knowledge/queue                        items needing a person (+ audit trail)
 *   POST /knowledge/relations/ID/decision        {action: confirm|reject|correct, gate?, note?, correction?}   (configuration rights)
 *   POST /knowledge/versions/DOC/decision        {action: accept|reject, version}                             (configuration rights)
 *   GET  /knowledge/resolve/RECORD               responsibility, contacts, providers, receivers, escalation
 *   GET  /knowledge/draft?record=ID&activity=ACT an information-request DRAFT (never sent)
 *   GET  /knowledge/export                       every relationship with its evidence (JSON)                   (configuration rights)
 *   GET  /knowledge/classification               document classification rules and how each ACC document is classified
 *   PUT  /knowledge/classification               {rules}                                                       (configuration rights)
 *   GET  /knowledge/review-pack                  a prepared batch review (decisions proposed, none applied)
 *   POST /knowledge/decisions/batch              {items:[{relationId, action, gate?, note?, correction?}], note?} (configuration rights)
 *   POST /knowledge/aliases                      {key, action: validate|reject, note?}                         (configuration rights)
 * Access (Phase 2.3.1): every route is server-side checked; the client's role selector is never trusted.
 *   - Contact details (e-mail addresses) are returned only to users with configuration rights. For everyone else they are
 *     removed from EVERY response, including evidence excerpts quoted from a contact directory.
 *   - Documents classified as restricted, and the relationships only they support, are hidden from users without those rights.
 *   - Writes, AI runs, exports and decisions need configuration rights.
 */
import { createHash } from 'node:crypto';
import { ApsError } from '../../../../shared/server/aps/oauth.mjs';
import { EXTRACTOR_VERSION, derivedRecords, discrepancies, dependencyEdges, extractDocument, graphState, locationAliases, relationIdOf, resolveRecord, roleProfile, traverse, usable } from './service.mjs';
import { knowledgeProviderFromEnv, PROMPT_VERSION } from './ai.mjs';
import { node } from './interpret.mjs';

const KNOWLEDGE_EXT = /\.(csv|xlsx|docx|txt|md|pdf)$/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** Removes e-mail addresses from any response (for users without configuration rights). */
export const redactContacts = value => (typeof value === 'string' ? value.replace(EMAIL, '[contact hidden]') : Array.isArray(value) ? value.map(redactContacts)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactContacts(v)])) : value);

/**
 * Which documents are read, and as what. First matching rule wins. Categories: governance (current governance, read),
 * historical (reference registers: read, shown, never used for resolution), engineering (listed, not read), ignore.
 * `restricted: true` hides a document's content from users without configuration rights. `simulated: true` labels the
 * documents as simulated governance (a project being a demonstration is not enough: it may hold actual engineering documents).
 */
export const DEFAULT_CLASSIFICATION = Object.freeze([
  { id: 'notes', label: 'README and placeholder notes', category: 'ignore', name: '(^|/)README', kind: 'Placeholder note' },
  { id: 'historical', label: 'Original register copies', category: 'historical', name: '^Original_' },
  { id: 'standards', label: 'Project Standards folder (governance)', category: 'governance', folder: 'Project Standards' },
  { id: 'other-pdf', label: 'PDFs in other folders (engineering)', category: 'engineering', ext: ['pdf'] },
  { id: 'other', label: 'Everything else (engineering)', category: 'engineering' },
]);
const CATEGORIES = ['governance', 'historical', 'engineering', 'ignore'];
/** "Project Files / <a folder named like the project> / 00 - Standards" → "00 - Standards" (any project's layout). */
const folderLabel = path => { const p = [...(path ?? [])]; if (p[0] === 'Project Files') p.shift(); if (p.length > 1 && /\b(project|poc)\b/i.test(p[0])) p.shift(); return p.join(' / '); };
/**
 * Table structures that are recognisable but not yet read (Phase 2.4 reports them instead of saying nothing):
 * RASCI matrices (a "Support" role) and information-exchange tables (supplier / receiver columns).
 */
export function unsupportedStructures(tables = []) {
  const out = new Set();
  for (const t of tables) {
    const h = (t.header ?? []).map(x => String(x).toLowerCase());
    if (t.interpreter) continue;
    if (h.some(x => /\bsupport\b|\(s\)/.test(x)) && h.some(x => /\(r\)|responsib|lead/.test(x))) out.add('RASCI responsibility matrix (the "Support" column has no equivalent yet)');
    if (h.some(x => /supplier|from party|sender/.test(x)) && h.some(x => /receiver|recipient|to party/.test(x))) out.add('information-exchange table (supplier / receiver columns are not mapped yet)');
    if (h.some(x => /\b(tag|equipment ref|panel id)\b/.test(x)) && h.some(x => /\b(kw|l\/s|rating|manufacturer|model)\b/.test(x))) out.add('equipment schedule (structured extraction is Priority 1)');
  }
  return [...out];
}
const CATEGORY_LABEL = { governance: 'Current governance', historical: 'Historical reference register', engineering: 'Engineering document (not read for governance)', ignore: 'Ignored' };
export function classifyItem(item, rules, { upload = false } = {}) {
  const name = String(item.name ?? item.fileName ?? ''), folder = (item.folderPath ?? []).join(' / '), ext = name.split('.').pop().toLowerCase();
  for (const r of rules) {
    if (upload && !r.name) continue;
    if (r.kind && item.kind !== r.kind && !(r.name && new RegExp(r.name, 'i').test(name))) continue;
    if (r.name && !new RegExp(r.name, 'i').test(name) && !r.kind) continue;
    if (r.folder && !folder.toLowerCase().includes(String(r.folder).toLowerCase())) continue;
    if (r.ext && !r.ext.includes(ext)) continue;
    return { category: r.category, rule: r.id, ruleLabel: r.label ?? r.id, restricted: Boolean(r.restricted), simulated: r.simulated === true };
  }
  return { category: upload ? 'governance' : 'engineering', rule: null, ruleLabel: upload ? 'Uploaded test document' : 'No rule matched', restricted: false, simulated: false };
}
const validRules = rules => Array.isArray(rules) && rules.length <= 50 && rules.every(r => r && typeof r.id === 'string' && CATEGORIES.includes(r.category)
  && ['restricted', 'simulated'].every(k => r[k] === undefined || typeof r[k] === 'boolean') && (r.label === undefined || (typeof r.label === 'string' && r.label.length < 200))
  && ['name', 'folder'].every(k => r[k] === undefined || (typeof r[k] === 'string' && r[k].length < 200)) && (r.ext === undefined || (Array.isArray(r.ext) && r.ext.every(x => /^[a-z0-9]{1,6}$/.test(x))))
  && (r.name === undefined || (() => { try { new RegExp(r.name); return true; } catch { return false; } })()));
const SIMULATED_MARKERS = /\b(simulated|demonstration|fictional|proposed|demo)\b|\.example\b/i;
const sha = b => createHash('sha256').update(b).digest('hex');

export function createKnowledgeRoutes({ root, getInventory, accLink, readAccFile, fileCategories = () => ({}), requireConfigure, canConfigure, actor, env = process.env, provider: injected = undefined, reconciledReport = () => [],
  reviewPack = () => null, storeys = () => [] }) {
  let providerInfo = injected !== undefined ? { provider: injected, label: injected ? injected.name ?? 'injected' : 'off' } : null;
  const ai = () => (providerInfo ??= knowledgeProviderFromEnv(env)).provider;
  const aiLabel = () => (providerInfo ??= knowledgeProviderFromEnv(env)).label;
  const configKey = (useAi, category = 'governance', flags = '') => `${EXTRACTOR_VERSION}|${category}${flags}|${useAi ? `${PROMPT_VERSION}|${ai()?.model ?? 'none'}` : 'tables'}`;
  const flagsOf = d => `${d.restricted ? '|restricted' : ''}${d.simulated ? '|simulated' : ''}`;

  const rulesOf = store => store.knowledge.decisions().filter(d => d.relation_id === 'config:classification').at(-1)?.detail?.rules ?? DEFAULT_CLASSIFICATION;
  /** Every ACC document Project Knowledge could read, with its classification. */
  function discovered(project, store) {
    if (!accLink(project).linked) return [];
    const rules = rulesOf(store);
    // Precedence: a category a person set in Project setup › this project's saved classification rules › the Project
    // setup suggestion (only when no rules were saved) › the default rules. Historical registers stay historical.
    const chosen = fileCategories(project) ?? {};
    const rulesSaved = store.knowledge.decisions().some(d => d.relation_id === 'config:classification');
    return (getInventory(project)?.items ?? []).filter(i => KNOWLEDGE_EXT.test(i.name) && i.latestVersion?.versionId).map(i => {
      const byRule = classifyItem(i, rules);
      const c = chosen[i.itemId];
      if (!c || byRule.category === 'historical' || (!c.explicit && rulesSaved)) return { item: i, ...byRule };
      return { item: i, ...byRule, category: c.category, rule: c.explicit ? 'project-setup' : 'project-setup-suggestion', ruleLabel: c.explicit ? 'Category set in Project setup' : 'Category suggested in Project setup' };
    });
  }
  /** Documents that are read: current governance and historical reference registers. */
  const candidates = (project, store) => discovered(project, store).filter(d => ['governance', 'historical'].includes(d.category));
  // Names the model may map to: only those that relationships with evidence still use (retired phrases are not offered).
  const knownNames = store => {
    const live = new Set(store.knowledge.evidence().map(e => e.relation_id));
    const keys = new Set(store.knowledge.relations().filter(r => live.has(r.id)).flatMap(r => [r.subject_key, r.object_key]));
    return [...new Set(store.knowledge.nodes().filter(n => keys.has(n.key) && ['role', 'team', 'record'].includes(n.type)).map(n => n.name))];
  };

  /** Earlier evidence rows of one document version, back as facts (to keep AI results when AI does not run this time). */
  function factsFromEvidence(k, rows) {
    const nodes = new Map(k.nodes().map(n => [n.key, n])), rels = new Map(k.relations().map(x => [x.id, x]));
    return rows.map(e => { const x = rels.get(e.relation_id); return x && { type: x.type, subject: nodes.get(x.subject_key), object: nodes.get(x.object_key), attrs: e.attrs, status: e.status, location: e.location, excerpt: e.excerpt, method: e.method, relationId: e.relation_id }; }).filter(f => f?.subject && f?.object);
  }

  async function processOne(store, { docId, version, versionNumber, fileName, bytes, source, uploadedBy = null, folder = null }, { useAi = false, force = false, simulatedProject = false, category = 'governance', rule = null, restricted = false, simulated = false } = {}) {
    const k = store.knowledge;
    const prev = k.document(docId, version);
    const ck = configKey(useAi, category, flagsOf({ restricted, simulated }));
    if (prev && prev.status === 'processed' && prev.sha256 === sha(bytes) && prev.config_key === ck && !force) return { docId, version, skipped: 'unchanged (cached)' };
    const provider = useAi ? ai() : null;
    try {
      const x = await extractDocument({ bytes, fileName, docRef: fileName, ai: category === 'governance' ? provider : null, knownNames: knownNames(store), cache: { get: key => k.cacheGet(key), put: (key, model, json) => k.cachePut(key, model, json) } });
      if (useAi && !provider) x.ai.status = `unavailable (${aiLabel()})`;
      if (!useAi && x.narrativeBlocks) x.ai.status = 'not requested';
      // AI results are never lost because AI did not run (off, unavailable or failing): the earlier AI evidence of this
      // same version is kept, with its validation status. A new version starts without AI facts until AI runs on it.
      let facts = x.facts.map(f => ({ ...f, relationId: relationIdOf(f.type, f.subject.key, f.object.key) }));
      if (x.ai.status !== 'run') {
        const earlier = factsFromEvidence(k, k.evidence().filter(e => e.doc_id === docId && e.version === version && String(e.method).startsWith('ai:')));
        if (earlier.length) {
          facts = [...facts, ...earlier.filter(f => !facts.some(g => g.relationId === f.relationId && g.location === f.location))];
          const n = new Set(earlier.map(f => f.relationId)).size;
          x.ai = { ...(prev?.stats?.ai ?? {}), status: `${x.ai.status}: ${n} earlier AI suggestion(s) of this version kept`, kept: n };
        }
      }
      if (category === 'historical') {
        // A historical register never changes what current documents say about an entity (titles, statuses …).
        const known = new Map(k.nodes().map(n => [n.key, n]));
        const keep = n => ({ ...n, attrs: known.get(n.key)?.attrs ?? {} });
        facts = facts.map(f => ({ ...f, subject: keep(f.subject), object: keep(f.object), status: 'reference' }));
      }
      const text = `${facts.map(f => f.excerpt).join(' ')} ${x.fullText ?? ''}`;
      const tablesRead = x.interpreters.filter(i => i !== 'register-copy').length > 0, proseRead = facts.some(f => String(f.method).startsWith('ai:'));
      const unsupported = unsupportedStructures(x.tables);
      // Simulated only when a rule says so or the document says so (an uploaded test document in a test project counts too).
      const isSimulated = simulated || SIMULATED_MARKERS.test(text) || SIMULATED_MARKERS.test(fileName) || (simulatedProject && source === 'upload');
      const classification = category === 'historical' ? 'Historical reference register (not current governance)'
        : !tablesRead && !proseRead ? (x.interpreters.includes('register-copy') ? 'Project register (reference copy)' : x.narrativeBlocks ? 'Governance document: prose only, waiting for AI extraction' : 'No governance content recognised')
          : isSimulated ? 'Simulated project governance (not approved; not a VTT engineering document)' : 'Project governance (not approved)';
      const classificationOut = !tablesRead && !proseRead && unsupported.length ? `Structure recognised but not supported yet: ${unsupported.join('; ')}` : classification;
      k.replaceEvidence(docId, version, facts.map(f => ({ ...f, fileName, versionNumber })));
      k.saveDocument({ docId, version, versionNumber, fileName, source, classification: classificationOut, format: x.format, sha256: sha(bytes), status: 'processed', configKey: ck,
        stats: { blocks: x.blocks, tables: x.tables, interpreters: x.interpreters, unsupported, narrativeBlocks: x.narrativeBlocks, facts: facts.length, ai: x.ai, uploadedBy, folder, category, rule, restricted, simulated: isSimulated,
          entities: new Set(facts.flatMap(f => [f.subject.key, f.object.key])).size, relationships: new Set(facts.map(f => f.relationId)).size } });
      return { docId, version, processed: true, facts: facts.length, classification: classificationOut, unsupported, ai: x.ai.status };
    } catch (error) {
      // A failed extraction keeps what the earlier processing of this version found (it is not replaced).
      if (!prev || prev.status !== 'processed') k.saveDocument({ docId, version, versionNumber, fileName, source, status: 'failed', error: String(error.message).slice(0, 300), configKey: ck, stats: { uploadedBy, folder, category, rule, restricted } });
      return { docId, version, failed: error.message, kept: prev?.status === 'processed' };
    }
  }

  async function sync(req, project, store, { useAi = false, only = null, force = false } = {}) {
    const out = [];
    for (const { item, category, rule, restricted, simulated } of candidates(project, store).filter(d => !only || d.item.itemId === only)) {
      const v = item.latestVersion;
      const existing = store.knowledge.document(item.itemId, v.versionId);
      // An unchanged version is not downloaded again; a version already read WITH AI is not re-read without it.
      const fl = flagsOf({ restricted, simulated });
      const done = existing?.status === 'processed' && (existing.config_key === configKey(useAi, category, fl) || (!useAi && existing.config_key === configKey(true, category, fl)));
      if (done && !force) { out.push({ docId: item.itemId, fileName: item.name, skipped: 'already processed (this version)' }); continue; }
      const bytes = await readAccFile(req, item.itemId, v.versionId, project);
      out.push({ fileName: item.name, category, ...(await processOne(store, { docId: item.itemId, version: v.versionId, versionNumber: v.versionNumber, fileName: item.name, bytes, source: 'acc',
        uploadedBy: v.createUserName ?? null, folder: folderLabel(item.folderPath) }, { useAi, force, simulatedProject: ['demo', 'test'].includes(project.kind), category, rule, restricted, simulated })) });
    }
    return out;
  }

  const records = (store, extra = []) => [...store.records(), ...extra];
  /** The graph; for users without configuration rights, restricted documents and what only they support are left out. */
  function state(store, { full = true } = {}) {
    const k = store.knowledge;
    const hidden = full ? new Set() : new Set(k.documents().filter(d => d.stats?.restricted).map(d => d.doc_id));
    if (!hidden.size) return graphState(k, store.records());
    const view = { ...k, documents: () => k.documents().filter(d => !hidden.has(d.doc_id)), evidence: () => k.evidence().filter(e => !hidden.has(e.doc_id)) };
    const onlyHidden = new Set(k.evidence().filter(e => hidden.has(e.doc_id)).map(e => e.relation_id));
    for (const e of view.evidence()) onlyHidden.delete(e.relation_id);
    const st = graphState(view, store.records());
    st.relations = st.relations.filter(r => !onlyHidden.has(r.id));
    const keys = new Set(st.relations.flatMap(r => [r.subject.key, r.object.key]));
    st.nodes = new Map([...st.nodes].filter(([key]) => keys.has(key)));
    st.conflicts = st.conflicts.filter(c => c.options.every(o => !onlyHidden.has(o.relationId)));
    return st;
  }

  function organisation(st, showContacts) {
    const rels = st.relations;
    const people = [...st.nodes.values()].filter(n => n.type === 'person').map(p => ({ name: p.name, personId: p.attrs?.personId ?? null, email: showContacts ? p.attrs?.email ?? null : p.attrs?.email ? 'hidden' : null,
      simulated: /simulated/i.test(p.attrs?.provenanceNote ?? '') || /\.example$/i.test(p.attrs?.email ?? ''),
      roles: rels.filter(r => r.type === 'performs' && r.subject.key === p.key).map(r => ({ role: r.object.name, status: r.status })),
      teams: rels.filter(r => r.type === 'member_of' && r.subject.key === p.key).map(r => r.object.name) }));
    const roles = [...new Set([...st.nodes.values()].filter(n => n.type === 'role').map(n => n.name))].sort();
    const teams = [...new Set([...st.nodes.values()].filter(n => n.type === 'team').map(n => n.name))].sort().map(t => ({ team: t,
      roles: rels.filter(r => r.type === 'role_in_team' && r.object.name === t).map(r => r.subject.name), people: people.filter(p => p.teams.includes(t)).map(p => p.name) }));
    const reporting = rels.filter(r => r.type === 'reports_to' && r.status !== 'rejected').map(r => ({ from: r.subject.name, to: r.object.name, scope: r.attrs.scope ?? null, status: r.status, relationId: r.id }));
    const memberships = rels.filter(r => r.type === 'member_of_group' && r.status !== 'rejected').map(r => ({ role: r.subject.name, group: r.object.name, status: r.status, established: usable(r), relationId: r.id }));
    const policies = rels.filter(r => r.type === 'policy_requires' && r.status !== 'rejected').map(r => ({ policy: r.subject.name, requires: r.object.name, status: r.status, relationId: r.id,
      sources: r.evidence.filter(e => e.current).map(e => ({ document: e.file_name, location: e.location, excerpt: e.excerpt, method: e.method })) }));
    const raciTypes = ['responsible_for', 'accountable_for', 'approves', 'consulted_on', 'informed_of'];
    const raci = new Map();
    for (const r of rels.filter(x => raciTypes.includes(x.type) && x.object.type === 'record' && x.status !== 'rejected')) {
      const row = raci.get(r.object.name) ?? { record: r.object.name, responsible_for: [], accountable_for: [], approves: [], consulted_on: [], informed_of: [] };
      row[r.type].push({ role: r.subject.name, status: r.status, relationId: r.id });
      raci.set(r.object.name, row);
    }
    const rules = [...st.nodes.values()].filter(n => n.type === 'rule').map(n => ({ ...n.attrs, source: rels.find(r => r.object.key === n.key)?.evidence?.[0]?.file_name ?? null }));
    const groups = [...new Set([...st.nodes.values()].filter(n => n.type === 'group').map(n => n.name))].sort();
    return { people, roles, groups, teams, reporting, memberships, policies, raci: [...raci.values()].sort((a, b) => a.record.localeCompare(b.record)), rules };
  }

  function queue(project, st, recs, store) {
    const evOf = r => r.evidence.filter(e => e.current).slice(0, 3).map(e => ({ document: e.file_name, location: e.location, excerpt: e.excerpt, method: e.method }));
    const item = (category, r, extra = {}) => ({ category, relationId: r.id, type: r.type, subject: r.subject.name, object: r.object.name, status: r.status, flags: r.flags, attrs: r.attrs, evidence: evOf(r).length ? evOf(r) : r.evidence.slice(0, 2), ...extra });
    const roleNames = new Set(st.relations.filter(r => ['responsible_for', 'accountable_for', 'provides', 'receives', 'escalation_for', 'first_contact_for', 'confirms'].includes(r.type) && usable(r) && ['role', 'group'].includes(r.subject.type)).map(r => r.subject.name));
    const missingContacts = [...roleNames].filter(role => !st.relations.some(r => r.type === 'performs' && r.object.name.toLowerCase() === role.toLowerCase() && ['documented', 'imported', 'confirmed'].includes(r.status)))
      .map(role => ({ category: 'Missing contact', role, note: 'Contact not established: no document assigns a person to this role.' }));
    const multi = new Map();
    for (const r of st.relations.filter(x => x.type === 'performs' && usable(x))) multi.set(r.object.name, [...(multi.get(r.object.name) ?? []), r]);
    const ambiguous = [...multi].filter(([, rs]) => rs.length > 1).map(([role, rs]) => ({ category: 'Ambiguous assignment', role, people: rs.map(r => r.subject.name), relationIds: rs.map(r => r.id) }));
    const all = discrepancies(st, recs, { report: reconciledReport(project), aliases: validatedAliases(store) });
    return {
      aiSuggested: st.relations.filter(r => r.status === 'ai_suggested').map(r => item('AI-suggested relationship', r)),
      memberships: st.relations.filter(r => r.type === 'member_of_group' && r.status === 'inferred').map(r => item('Group membership (not established)', r)),
      aliases: locationAliases(all, store.knowledge.decisions(), storeys(project)),
      resolvedByAlias: all.filter(d => d.resolved),
      // Engineering dependencies stay unverified until an engineer confirms them, even when a governance table lists them.
      inferred: st.relations.filter(r => r.type === 'depends_on' && !['confirmed', 'rejected'].includes(r.status) && (r.status === 'inferred' || r.flags.includes('engineering inference in the project records')))
        .map(r => item('Unverified engineering dependency', r)),
      conflicts: st.conflicts.map(c => ({ category: 'Conflicting documents', ...c })),
      ambiguous, missingContacts,
      outdated: all.filter(d => !d.resolved),
      versionChanges: st.changes.filter(c => !c.accepted).map(c => ({ category: 'Document version change', ...c,
        changedAttributes: c.changed.map(x => { const r = st.relations.find(y => y.id === x.relationId); return { ...x, subject: r?.subject.name, type: r?.type, object: r?.object.name, evidence: r ? item('changed', r).evidence : [] }; }),
        addedRelations: c.added.map(id => st.relations.find(r => r.id === id)).filter(Boolean).map(r => item('added', r)),
        removedRelations: c.removed.map(id => st.relations.find(r => r.id === id)).filter(Boolean).map(r => item('removed', r)) })),
      pendingChanges: st.relations.filter(r => r.status === 'pending_change').length,
      audit: st.decisions.slice(-50).reverse(),
    };
  }

  /** What a blocker needs, why, from whom, and when to escalate — for the Activity Investigation. */
  function validatedAliases(store) {
    const last = new Map();
    for (const d of store.knowledge.decisions().filter(x => String(x.relation_id).startsWith('alias:'))) last.set(d.relation_id.slice(6), d);
    return new Map([...last].filter(([, d]) => d.action === 'validate_alias'));
  }

  function blockerContext(project, store, activity, { showContacts }) {
    const st = state(store, { full: showContacts });
    if (!st.docs.length) return null;
    const recs = store.records();
    const edges = dependencyEdges(st, recs);
    const out = {};
    for (const p of activity.prerequisites.filter(x => ['blocker', 'risk', 'unknown'].includes(x.classification) && x.kind !== 'activity')) {
      const res = resolveRecord(st, recs, p.refId, { showContacts });
      const upstream = traverse(edges, p.refId, { depth: 4 }).upstream.nodes.filter(n => !n.startsWith('IFC'));
      const down = traverse(edges, p.refId, { depth: 4 }).downstream.nodes;
      const recOf = id => recs.find(r => r.id === id);
      // The root cause is the DEEPEST incomplete input upstream (breadth-first order: deeper nodes come later).
      const rootCause = upstream.map(recOf).filter(r => r && ['Missing', 'Incomplete'].includes(r.status)).at(-1) ?? null;
      const providerRes = rootCause ? resolveRecord(st, recs, rootCause.id, { showContacts }) : null;
      const noRecovery = !p.recoveryDate;
      out[p.refId] = {
        missing: p.explanation, why: p.why ?? p.condition ?? null, source: p.source ? `${p.source.fileName ?? ''}${p.source.row ? ` row ${p.source.row}` : ''}` : null,
        rootCause: rootCause ? { id: rootCause.id, title: rootCause.title ?? rootCause.name, status: rootCause.status, evidence: rootCause.evidence ?? null, sourceRefs: rootCause.sourceRefs ?? null,
          providers: providerRes.providers.length ? providerRes.providers : providerRes.responsible, receivers: providerRes.receivers, escalation: providerRes.escalation, procedure: providerRes.procedure } : null,
        responsible: res.responsible, accountable: res.accountable, providers: res.providers, receivers: res.receivers,
        affectedDeliverables: down.filter(id => recOf(id)?.kind === 'deliverable'), affectedActivities: down.filter(id => recOf(id)?.kind === 'activity'),
        action: p.action ?? null, procedure: res.procedure,
        escalation: res.procedure ? { roles: res.escalation, when: res.procedure.when, now: noRecovery && /no recovery|overdue|threatened|outstanding|missed/i.test(res.procedure.when ?? '') ? 'Escalation criteria met: no committed recovery date.' : null } : null,
        conflicts: res.conflicts,
      };
    }
    return out;
  }

  /** Draft purposes (Phase 3): the same recipient resolution, a different subject and opening. Nothing is ever sent. */
  const DRAFT_TYPES = { information: ['Information request', 'Required information'], review_reminder: ['Review reminder', 'Review needed'], coordination: ['Coordination request', 'Coordination item'],
    correction: ['Model correction request', 'Correction needed'], clarification: ['Clarification request', 'Clarification needed'], resubmission: ['Resubmission request', 'Submission needed'],
    recovery: ['Recovery request', 'Recovery needed'], escalation: ['Escalation', 'Escalated item'], submission: ['Submission reminder', 'Submission outstanding'],
    acknowledgement: ['Acknowledgement request', 'Acknowledgement needed'] };
  function draft(project, store, recordId, activityId, { showContacts, type = 'information' }) {
    const [subjectLabel, leadLabel] = DRAFT_TYPES[type] ?? DRAFT_TYPES.information;
    const st = state(store, { full: showContacts });
    const recs = store.records();
    const rec = recs.find(r => r.id === recordId);
    if (!rec) throw new ApsError('NOT_FOUND', 404, `No record ${recordId}.`);
    const res = resolveRecord(st, recs, recordId, { showContacts });
    // An escalation goes to the documented escalation route; everything else to the provider / responsible role.
    const escalationTo = type === 'escalation' ? (res.escalation ?? []).map(e => ({ role: e.role, contact: e.contact, evidence: { sources: res.procedure ? [{ document: res.procedure.source ?? 'communication rule', location: res.procedure.trigger }] : [] } }))[0] ?? null : null;
    const to = type === 'escalation' ? escalationTo : (['review_reminder', 'acknowledgement'].includes(type) ? res.responsible : (res.providers.length ? res.providers : res.responsible))[0] ?? null;
    const person = to?.contact?.people?.[0] ?? null;
    const edges = dependencyEdges(st, recs);
    const down = traverse(edges, recordId, { depth: 4 }).downstream.nodes;
    const deliverables = down.filter(id => recs.find(r => r.id === id)?.kind === 'deliverable');
    const activities = down.filter(id => recs.find(r => r.id === id)?.kind === 'activity');
    const need = res.receivers.find(r => r.requiredBy)?.requiredBy ?? rec.requiredBy ?? null;
    const rfi = st.relations.find(r => r.type === 'concerns' && r.object.name === recordId)?.subject;
    const recipient = type === 'escalation' && !to ? 'Escalation route not established: no communication rule in the project documents covers this record' : person ? `${person.name}${person.email ? ` <${person.email}>` : ''} — ${to.role}` : to ? `${to.role} (contact not established${res.procedure?.firstContact && /if blank/i.test(res.procedure.firstContact) ? `; route via ${/if blank,\s*([^;]+?)\s+for routing/i.exec(res.procedure.firstContact)?.[1] ?? 'the information manager'}` : ''})` : 'Contact not established';
    const cc = [...(type === 'escalation' ? [...res.responsible, ...res.providers].map(r => r.role) : []), ...res.accountable.map(a => a.role), ...res.receivers.map(r => r.role)].filter((v, i, a) => v && a.indexOf(v) === i && v !== to?.role);
    const subject = `${subjectLabel}: ${rec.title ?? rec.name ?? recordId} (${recordId})`;
    const simulated = Boolean(person?.simulated) || ['demo', 'test'].includes(project.kind);
    const sources = [...(to?.evidence?.sources ?? []), ...(rfi ? st.relations.filter(r => r.type === 'concerns' && r.object.name === recordId).flatMap(r => r.evidence.filter(e => e.current).map(e => ({ document: e.file_name, location: e.location, excerpt: e.excerpt }))) : []),
      ...(rec.sourceRefs ? [{ document: rec._meta?.fileName ?? 'project register', location: recordId, excerpt: rec.sourceRefs }] : [])].slice(0, 6);
    const lines = [
      `${leadLabel}: ${type === 'information' ? rfi?.attrs?.request || rec.evidence || rec.title || recordId : `${rec.title ?? rec.name ?? recordId} (${recordId}, ${String(rec.status ?? rec.acceptance ?? 'outstanding').toLowerCase()})`}`,
      type === 'review_reminder' ? `Please confirm the review decision${rec.revision ? ` for revision ${rec.revision}` : ''} and the date it will be released.` : null,
      type === 'recovery' ? 'Please confirm a committed recovery date and the actions behind it.' : null,
      type === 'escalation' ? `Escalated because: ${res.procedure?.when ?? 'the escalation criteria in the project procedure'}.` : null,
      type === 'correction' ? `Please correct the model and issue a new version; the finding is re-checked on the next version.` : null,
      type === 'coordination' ? `Please review this coordination finding (${rec.evidenceStatus ?? 'computed'}) and confirm whether it is an actionable clash, an intentional connection or a penetration.` : null,
      rec.evidence ? `What the source shows: ${rec.evidence}` : null,
      `Why: ${activityId ? `${activityId} cannot be confirmed ready while ${recordId} is ${String(rec.status ?? rec.acceptance ?? 'outstanding').toLowerCase()}.` : `${recordId} is ${String(rec.status ?? rec.acceptance ?? 'outstanding').toLowerCase()}.`}`,
      need ? `Needed by: ${need}` : null,
      deliverables.length ? `Affected deliverables: ${deliverables.join(', ')}` : null,
      activities.length ? `Potentially affected activities: ${activities.join(', ')} (no delay is calculated)` : null,
      rec.sourceRefs ? `Source: ${rec.sourceRefs}` : null,
      res.procedure ? `Procedure: ${res.procedure.trigger} — first contact ${res.procedure.firstContact}; escalate to ${res.procedure.escalation} when ${res.procedure.when}.` : null,
      sources.length ? `\nSource references:\n${sources.map(x => `- ${x.document} · ${x.location}`).join('\n')}` : null,
    ].filter(x => x !== null);
    const message = lines.join('\n');
    return { recordId, activityId, type, to: recipient, recipient, cc, subject, message, sources, simulatedContacts: simulated, contactEstablished: Boolean(person),
      body: `DRAFT — not sent.${simulated ? ' Contact identities are simulated.' : ''}\n\nTo: ${recipient}\n${cc.length ? `Cc: ${cc.join('; ')}\n` : ''}Subject: ${subject}\n\n${message}`, sent: false, resolution: res };
  }

  const CORRECTABLE_TYPES = new Set(['responsible_for', 'accountable_for', 'approves', 'consulted_on', 'informed_of', 'reviews', 'produces', 'maintains', 'consolidates', 'coordinates', 'routes', 'provides', 'receives',
    'requires', 'reports_to', 'escalates_to', 'depends_on', 'confirms', 'policy_requires', 'member_of_group']);
  const NODE_TYPES = new Set(['role', 'group', 'team', 'person', 'record', 'information', 'policy', 'organisation']);

  /** One decision on one relationship, recorded in the audit trail. */
  function decideOne(store, st, r, body, by, batch = null) {
    const k = store.knowledge;
    const base = { from: r.status, ...(batch ? { batch } : {}) };
    if (body.action === 'confirm') return k.decide(r.id, 'confirm', { detail: { ...base, gate: ['Mandatory', 'Advisory'].includes(body.gate) ? body.gate : 'Advisory' }, note: body.note ?? null, by });
    if (body.action === 'reject') return k.decide(r.id, 'reject', { detail: base, note: body.note ?? null, by });
    if (body.action !== 'correct') throw new ApsError('INVALID_ACTION', 400, 'action must be confirm, reject or correct.');
    const c = body.correction ?? {};
    if (!c.subject && !c.object && !c.type) throw new ApsError('INVALID_CORRECTION', 400, 'A correction names the corrected subject, object or relationship type.');
    if (c.type && !CORRECTABLE_TYPES.has(c.type)) throw new ApsError('INVALID_CORRECTION', 400, `Unknown relationship type ${c.type}.`);
    for (const t of [c.subjectType, c.objectType]) if (t && !NODE_TYPES.has(t)) throw new ApsError('INVALID_CORRECTION', 400, `Unknown entity type ${t}.`);
    const subjType = c.subjectType ?? (r.subject.type === 'person' ? 'role' : r.subject.type), objType = c.objectType ?? r.object.type;
    const subj = c.subject || c.subjectType ? node(subjType, c.subject ?? r.subject.name) : r.subject;
    const obj = c.object || c.objectType ? node(objType, c.object ?? r.object.name) : r.object;
    const type = c.type ?? r.type;
    const src = r.evidence.find(e => e.current) ?? r.evidence[0] ?? {};
    // The correction keeps the source it corrects: same document, location and excerpt, plus the reviewer's note.
    const corrected = { type, subject: subj, object: obj, attrs: { ...r.attrs, correctionNote: body.note ?? null, corrects: r.id }, status: 'documented',
      location: `${src.file_name ?? 'source'} · ${src.location ?? ''} (corrected)`, excerpt: src.excerpt ?? body.note ?? 'User correction', method: 'user:correction' };
    const existing = k.evidence().filter(e => e.doc_id === 'user:corrections');
    const keep = factsFromEvidence(k, existing).map(f => ({ ...f, fileName: 'User corrections' }));
    const cid = relationIdOf(type, subj.key, obj.key);
    k.replaceEvidence('user:corrections', 'current', [...keep.filter(x => x.relationId !== cid), { ...corrected, relationId: cid, fileName: 'User corrections' }]);
    if (!k.document('user:corrections', 'current')) k.saveDocument({ docId: 'user:corrections', version: 'current', fileName: 'User corrections', source: 'user', classification: 'User corrections', status: 'processed' });
    k.decide(r.id, 'reject', { detail: { ...base, correctedBy: cid }, note: body.note ?? 'corrected', by });
    return k.decide(cid, 'confirm', { detail: { ...base, gate: body.gate ?? 'Advisory', corrects: r.id }, note: body.note ?? null, by });
  }

  /** The prepared review for this project (if any), matched to the current relationships. Nothing is applied. */
  function preparedReview(project, st) {
    const pack = reviewPack(project);
    if (!pack) return null;
    const lc = x => String(x ?? '').toLowerCase();
    return { ...pack, items: pack.items.map(i => {
      const r = st.relations.find(x => x.type === i.type && lc(x.subject.name) === lc(i.subject) && lc(x.object.name) === lc(i.object));
      return { ...i, relationId: r?.id ?? null, status: r?.status ?? 'not found', decided: Boolean(r?.decision), decision: r?.decision ? { action: r.decision.action, by: r.decision.by, at: r.decision.at } : null,
        evidence: r ? r.evidence.filter(e => e.current).slice(0, 3).map(e => ({ document: e.file_name, location: e.location, excerpt: e.excerpt, method: e.method })) : [] };
    }) };
  }

  async function handle(req, res, path, url, method, project, sendJsonRaw, readBody) {
    if (!path.startsWith('/intel/knowledge/')) return false;
    const store = root.forProject(project.id);
    const showContacts = canConfigure(req).ok;
    const sendJson = (r, code, payload) => sendJsonRaw(r, code, showContacts ? payload : redactContacts(payload));
    const sub = path.slice('/intel/knowledge'.length);
    let m;
    if (method === 'GET' && sub === '/documents') {
      const docs = store.knowledge.documents().filter(d => showContacts || !d.stats?.restricted);
      const processed = new Set(docs.map(d => `${d.doc_id}|${d.version}`));
      const all = discovered(project, store).filter(d => showContacts || !d.restricted);
      const pending = all.filter(d => ['governance', 'historical'].includes(d.category) && !processed.has(`${d.item.itemId}|${d.item.latestVersion.versionId}`))
        .map(d => ({ docId: d.item.itemId, fileName: d.item.name, version: d.item.latestVersion.versionNumber, folder: folderLabel(d.item.folderPath), category: d.category }));
      const notRead = all.filter(d => ['engineering', 'ignore'].includes(d.category)).map(d => ({ fileName: d.item.name, folder: folderLabel(d.item.folderPath), category: d.category, categoryLabel: CATEGORY_LABEL[d.category], rule: d.ruleLabel,
        version: d.item.latestVersion.versionNumber, processedEarlier: docs.some(x => x.doc_id === d.item.itemId) }));
      const categoryOf = new Map(all.map(d => [d.item.itemId, d]));
      const withCategory = docs.map(d => { const c = categoryOf.get(d.doc_id); const category = c?.category ?? d.stats?.category ?? (d.source === 'user' ? 'user' : 'governance'); return { ...d, category, categoryLabel: CATEGORY_LABEL[category] ?? category, rule: c?.ruleLabel ?? d.stats?.rule ?? null }; });
      sendJson(res, 200, { documents: withCategory, pending, notRead, ignored: notRead.filter(d => d.category === 'ignore'), ai: aiLabel(), acc: accLink(project), canRun: showContacts });
      return true;
    }
    if (method === 'GET' && sub === '/classification') {
      sendJson(res, 200, { rules: rulesOf(store), defaults: DEFAULT_CLASSIFICATION, categories: CATEGORY_LABEL, canEdit: showContacts, history: store.knowledge.decisions().filter(d => d.relation_id === 'config:classification').map(d => ({ at: d.at, by: d.by, note: d.note })),
        documents: discovered(project, store).filter(d => showContacts || !d.restricted).map(d => ({ fileName: d.item.name, folder: folderLabel(d.item.folderPath), category: d.category, rule: d.rule, restricted: d.restricted })) });
      return true;
    }
    if (method === 'PUT' && sub === '/classification') {
      const rights = requireConfigure(req);
      const body = await readBody(req, 32_768);
      const rules = body.reset ? DEFAULT_CLASSIFICATION : body.rules;
      if (!validRules(rules)) throw new ApsError('INVALID_RULES', 400, 'Each rule needs an id and a category (governance, historical, engineering or ignore); name is a regular expression, folder a text, ext a list of extensions.');
      store.knowledge.decide('config:classification', 'set_classification', { detail: { rules }, note: body.note ?? null, by: `${actor(req)} (${rights.basis})` });
      sendJson(res, 200, { ok: true, rules });
      return true;
    }
    if (method === 'POST' && sub === '/sync') {
      requireConfigure(req);
      const body = await readBody(req, 4096);
      sendJson(res, 200, { results: await sync(req, project, store, { useAi: Boolean(body.ai), force: Boolean(body.force) }) });
      return true;
    }
    if (method === 'POST' && (m = /^\/documents\/([^/]+)\/reprocess$/.exec(sub))) {
      requireConfigure(req);
      const body = await readBody(req, 4096);
      const docId = decodeURIComponent(m[1]);
      const local = store.knowledge.documents().find(d => d.doc_id === docId && d.source === 'upload');
      if (local) throw new ApsError('UPLOAD_ONLY', 409, 'Uploaded documents are reprocessed by uploading them again.');
      sendJson(res, 200, { results: await sync(req, project, store, { useAi: Boolean(body.ai), only: docId, force: true }) });
      return true;
    }
    if (method === 'POST' && sub === '/upload') {
      requireConfigure(req);
      const body = await readBody(req, 12_000_000);
      if (!body.fileName || !body.contentBase64) throw new ApsError('FILE_REQUIRED', 400, 'fileName and contentBase64 are required.');
      const bytes = Buffer.from(String(body.contentBase64), 'base64');
      const docId = String(body.docId ?? `upload:${body.fileName}`);
      const versionNumber = Number(body.versionNumber ?? 1);
      const cls = CATEGORIES.includes(body.category) ? { category: body.category, rule: 'upload', restricted: Boolean(body.restricted) } : { ...classifyItem({ name: body.fileName }, rulesOf(store), { upload: true }), ...(body.restricted ? { restricted: true } : {}) };
      if (!['governance', 'historical'].includes(cls.category)) { sendJson(res, 200, { docId, skipped: `classified as ${cls.category}: not read` }); return true; }
      sendJson(res, 200, await processOne(store, { docId, version: `upload-v${versionNumber}`, versionNumber, fileName: String(body.fileName).slice(0, 200), bytes, source: 'upload', uploadedBy: actor(req) }, { useAi: Boolean(body.ai), simulatedProject: ['demo', 'test'].includes(project.kind), ...cls }));
      return true;
    }
    const st = state(store, { full: showContacts });
    const recs = records(store);
    if (method === 'GET' && sub === '/summary') {
      const by = st.relations.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});
      const types = st.relations.reduce((a, r) => ({ ...a, [r.type]: (a[r.type] ?? 0) + 1 }), {});
      const ents = [...st.nodes.values()].reduce((a, n) => ({ ...a, [n.type]: (a[n.type] ?? 0) + 1 }), {});
      sendJson(res, 200, { documents: st.docs.filter(d => d.current).length, documentVersions: st.docs.length, entities: st.nodes.size, entitiesByType: ents, relationships: st.relations.length, byStatus: by, byType: types,
        conflicts: st.conflicts.length, versionChanges: st.changes.filter(c => !c.accepted).length, ai: aiLabel() });
      return true;
    }
    if (method === 'GET' && sub === '/organisation') { sendJson(res, 200, organisation(st, showContacts)); return true; }
    if (method === 'GET' && (m = /^\/roles\/(.+)$/.exec(sub))) { sendJson(res, 200, roleProfile(st, decodeURIComponent(m[1]), { showContacts })); return true; }
    if (method === 'GET' && sub === '/dependencies') {
      const start = url.searchParams.get('node');
      const edges = dependencyEdges(st, recs, { modelMappings: store.mappings('model') });
      const nodes = [...new Set(edges.flatMap(e => [e.from, e.to]))].filter(Boolean).sort();
      if (!start) {
        // ?list=1: the records of the graph with their names (a searchable picker; no owners resolved here)
        const items = url.searchParams.get('list') ? nodes.filter(id => !String(id).startsWith('IFC')).map(id => { const r = recs.find(x => x.id === id); return { id, kind: r?.kind ?? 'reference', title: r?.title ?? r?.name ?? r?.item ?? null, status: r?.status ?? r?.acceptance ?? null, discipline: r?.discipline ?? null, type: r?.type ?? null }; }) : undefined;
        sendJson(res, 200, { nodes, ...(items ? { items } : {}) }); return true;
      }
      const t = traverse(edges, start, { depth: Number(url.searchParams.get('depth') ?? 4) });
      // Each box names the role responsible for (or providing) the record, from usable relationships or the record's own owner field.
      const ownerOf = id => { const res = resolveRecord(st, recs, id); const o = [...res.providers, ...res.responsible].find(x => x.status !== 'rejected'); return o ? { role: o.role, status: o.status } : null; };
      const label = id => { const r = recs.find(x => x.id === id); return { id, kind: r?.kind ?? (String(id).startsWith('IFC') ? 'ifc' : 'reference'), title: r?.title ?? r?.name ?? r?.item ?? null, status: r?.status ?? r?.acceptance ?? null, provenance: r?._meta?.provenance ?? null, exists: Boolean(r), owner: r ? ownerOf(id) : null }; };
      const rel = e => (e.relationId ? st.relations.find(r => r.id === e.relationId) : null);
      const withEv = e => ({ ...e, evidence: rel(e)?.evidence?.map(x => ({ document: x.file_name, location: x.location, excerpt: x.excerpt, method: x.method, current: x.current })) ?? null });
      sendJson(res, 200, { start: label(start), upstream: { nodes: t.upstream.nodes.map(label), edges: t.upstream.edges.map(withEv) }, downstream: { nodes: t.downstream.nodes.map(label), edges: t.downstream.edges.map(withEv) },
        responsibility: recs.some(r => r.id === start) ? resolveRecord(st, recs, start, { showContacts }) : null, nodes });
      return true;
    }
    if (method === 'GET' && sub === '/queue') { sendJson(res, 200, { ...queue(project, st, recs, store), reviewPack: preparedReview(project, st), canDecide: canConfigure(req).ok }); return true; }
    if (method === 'GET' && sub === '/review-pack') { sendJson(res, 200, preparedReview(project, st) ?? { items: [] }); return true; }
    if (method === 'POST' && sub === '/decisions/batch') {
      const rights = requireConfigure(req);
      const body = await readBody(req, 65_536);
      const items = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
      if (!items.length) throw new ApsError('NOTHING_TO_DECIDE', 400, 'items is a non-empty list of {relationId, action}.');
      const missing = items.filter(i => !st.relations.some(x => x.id === i.relationId));
      if (missing.length) throw new ApsError('NOT_FOUND', 404, `No relationship ${missing.map(i => i.relationId).join(', ')}.`);
      const batch = `batch-${Date.now().toString(36)}`;
      const by = `${actor(req)} (${rights.basis})`;
      for (const i of items) { const now = state(store); decideOne(store, now, now.relations.find(x => x.id === i.relationId), { ...i, note: [body.note, i.note].filter(Boolean).join(' — ') || null }, by, batch); }
      sendJson(res, 200, { ok: true, batch, decided: items.length });
      return true;
    }
    if (method === 'POST' && sub === '/aliases') {
      const rights = requireConfigure(req);
      const body = await readBody(req, 4096);
      const known = locationAliases(discrepancies(st, recs, { report: reconciledReport(project), aliases: validatedAliases(store) }), store.knowledge.decisions(), storeys(project));
      const a = known.find(x => x.key === body.key);
      if (!a) throw new ApsError('NOT_FOUND', 404, 'No such location alias proposal.');
      if (!['validate', 'reject'].includes(body.action)) throw new ApsError('INVALID_ACTION', 400, 'action must be validate or reject.');
      store.knowledge.decide(`alias:${a.key}`, `${body.action}_alias`, { detail: { from: a.from, to: a.to, records: a.records, storeys: a.storeys }, note: body.note ?? null, by: `${actor(req)} (${rights.basis})` });
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (method === 'POST' && (m = /^\/relations\/([0-9a-f]{16})\/decision$/.exec(sub))) {
      const rights = requireConfigure(req);
      const body = await readBody(req, 16_384);
      const r = st.relations.find(x => x.id === m[1]);
      if (!r) throw new ApsError('NOT_FOUND', 404, 'No such relationship.');
      const by = `${actor(req)} (${rights.basis})`;
      decideOne(store, st, r, body, by);
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (method === 'POST' && (m = /^\/versions\/([^/]+)\/decision$/.exec(sub))) {
      const rights = requireConfigure(req);
      const body = await readBody(req, 4096);
      const docId = decodeURIComponent(m[1]);
      const ch = st.changes.find(c => c.docId === docId && c.toVersion === body.version);
      if (!ch) throw new ApsError('NOT_FOUND', 404, 'No pending change for that document version.');
      const by = `${actor(req)} (${rights.basis})`;
      if (body.action === 'accept') store.knowledge.decide(`doc:${docId}`, 'accept_version', { detail: { docId, version: ch.toVersion }, note: body.note ?? null, by });
      else if (body.action === 'reject') {
        for (const id of ch.added) store.knowledge.decide(id, 'reject', { detail: { version: ch.toVersion }, note: body.note ?? 'version change rejected', by });
        // The earlier values stay in force: keep them explicitly, since the new version no longer states them.
        for (const id of ch.removed) store.knowledge.decide(id, 'confirm', { detail: { keptOnVersionReject: ch.toVersion }, note: body.note ?? 'kept: version change rejected', by });
        store.knowledge.decide(`doc:${docId}`, 'accept_version', { detail: { docId, version: ch.toVersion, rejectedAdditions: true }, note: body.note ?? null, by }); }
      else throw new ApsError('INVALID_ACTION', 400, 'action must be accept or reject.');
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (method === 'GET' && (m = /^\/resolve\/(.+)$/.exec(sub))) { sendJson(res, 200, resolveRecord(st, recs, decodeURIComponent(m[1]), { showContacts })); return true; }
    if (method === 'GET' && sub === '/draft') { sendJson(res, 200, draft(project, store, url.searchParams.get('record'), url.searchParams.get('activity'), { showContacts, type: url.searchParams.get('type') ?? 'information' })); return true; }
    if (method === 'GET' && sub === '/export') {
      requireConfigure(req);
      sendJson(res, 200, { project: project.id, exportedAt: new Date().toISOString(), relationships: st.relations.map(r => ({ id: r.id, type: r.type, subject: r.subject.name, subjectType: r.subject.type, object: r.object.name, objectType: r.object.type,
        status: r.status, flags: r.flags, attrs: r.attrs, evidence: r.evidence.map(e => ({ document: e.file_name, docId: e.doc_id, version: e.version, versionNumber: e.version_number, location: e.location, excerpt: e.excerpt, method: e.method, extractedAt: e.extracted_at, current: e.current, status: e.status })) })),
        conflicts: st.conflicts, discrepancies: discrepancies(st, recs, { report: reconciledReport(project), aliases: validatedAliases(store) }), aliases: locationAliases(discrepancies(st, recs, { report: reconciledReport(project), aliases: validatedAliases(store) }), store.knowledge.decisions(), storeys(project)) });
      return true;
    }
    throw new ApsError('NOT_FOUND', 404, `Unknown knowledge route ${method} ${sub}.`);
  }

  /** The validation queue (read-only) for other views, e.g. the role workspaces (Phase 3). Nothing is decided here. */
  const queueOf = (project, store, { full = true } = {}) => { const st = state(store, { full }); return queue(project, st, store.records(), store); };
  return { handle, derived: store => derivedRecords(state(store), store.records()), blockerContext, sync, processOne, state, redact: redactContacts, queueOf, draft };
}
