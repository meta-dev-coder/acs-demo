/**
 * Project Knowledge (Phase 2.3): documents → evidence-backed relationships → responsibility, dependencies, readiness.
 *
 * Relationship status (effective, computed from evidence and decisions):
 *   documented     stated explicitly in a governance table
 *   imported       read deterministically from a register-like table (MIDP / TIDP)
 *   ai_suggested   extracted by the model from prose (validated against the text, not yet confirmed)
 *   inferred       an engineering inference recorded in the project's own records (e.g. a dependency basis
 *                  "Engineering workflow (inferred)") — needs engineering confirmation
 *   confirmed      confirmed by an authorised person          rejected  rejected by an authorised person
 *   conflict       documents disagree about a slot that takes one answer (who is responsible for X; who holds role R)
 *   pending_change a new document version adds it; usable only after the change is accepted
 *   stale          no current document version supports it any more
 *   reference      stated only in a historical reference register (shown, never used for resolution)
 * Usable for resolution: documented, imported, confirmed (and, until a pending change is accepted, the earlier value).
 * Readiness: only CONFIRMED dependencies add prerequisite links or upstream inputs; nothing else changes the engine.
 */
import { createHash } from 'node:crypto';
import { parseDocument } from './parse.mjs';
import { interpretTable, isRecordId, node, norm } from './interpret.mjs';
import { cacheKey, extractionRequest, replyJson, validateExtraction } from './ai.mjs';

export const EXTRACTOR_VERSION = 'pi-knowledge-extract-1';
const sha = s => createHash('sha256').update(s).digest('hex');
export const relationIdOf = (type, s, o) => sha(`${type}|${s}|${o}`).slice(0, 16);
const USABLE = new Set(['documented', 'imported', 'confirmed']);
const RANK = { documented: 4, imported: 3, ai_suggested: 2, inferred: 1, reference: 0 };
/** Slots that take ONE answer: different answers from different documents are a conflict. */
const FUNCTIONAL = { responsible_for: 'object', accountable_for: 'object' };
const KIND_OF_PREFIX = { ACT: 'activity', DEL: 'deliverable', RV: 'review', CL: 'issue', PO: 'procurement', DI: 'designInput', AF: 'auditFinding', MT: 'modellingTask' };
const TRIGGER_WORDS = { designInput: ['design input', 'input'], review: ['approval', 'review'], deliverable: ['deliverable'], issue: ['coordination', 'issue', 'clash'],
  procurement: ['material', 'procurement', 'delivery'], activity: ['activity', 'construction'], modellingTask: ['model', 'task'], auditFinding: ['quality', 'audit', 'model'] };

// ---------------------------------------------------------------- processing

/** Facts a document version gives: tables deterministically, status claims by pattern, prose by AI (optional). */
export async function extractDocument({ bytes, fileName, docRef, ai = null, cache = null, knownNames = [] }) {
  const parsed = await parseDocument(bytes, fileName);
  const facts = [], interpreters = [], tables = [];
  for (const b of parsed.blocks.filter(x => x.kind === 'table')) {
    const { interpreter, facts: f } = interpretTable(b);
    tables.push({ location: b.location, header: b.header, rows: b.rows.length, interpreter: interpreter?.id ?? null });
    if (interpreter) { interpreters.push(interpreter.id); facts.push(...f.map(x => ({ ...x, docCode: b.docCode ?? null }))); }
  }
  const narrative = parsed.blocks.filter(b => b.kind === 'paragraph');
  // Status claims about records in prose ("DI-001 is marked Missing") — recorded so they can be compared, never applied.
  for (const b of narrative) {
    for (const m of b.text.matchAll(/\b([A-Z]{1,6}-\d{2,4})\b[^.;]*?\b(missing|not submitted|superseded|accepted|approved)\b/gi)) {
      facts.push({ type: 'claims_status', subject: node('document', docRef), object: node('record', m[1]), attrs: { claim: m[2] }, status: 'documented', location: b.location, excerpt: m[0], method: 'pattern:status-claim' });
    }
  }
  const aiStats = { status: ai ? 'run' : 'not run', sections: 0, accepted: 0, rejected: 0, cached: 0, rejectedSamples: [], acceptedSamples: [] };
  if (ai && narrative.length) {
    const bySection = new Map();
    for (const b of narrative) { if (!bySection.has(b.section)) bySection.set(b.section, []); bySection.get(b.section).push(b); }
    for (const [section, paragraphs] of bySection) {
      const request = extractionRequest(section, paragraphs, knownNames);
      const ckey = cacheKey(ai.model, request);
      let json = cache?.get(ckey) ?? null;
      if (json) aiStats.cached += 1;
      else {
        try { json = replyJson(await ai.complete(request)); cache?.put(ckey, ai.model, json); } catch (error) { aiStats.status = `error: ${String(error.message).slice(0, 160)}`; continue; }
      }
      aiStats.sections += 1;
      const { accepted, rejected } = validateExtraction(json, paragraphs);
      aiStats.accepted += accepted.length; aiStats.rejected += rejected.length;
      aiStats.rejectedSamples.push(...rejected.slice(0, 5).map(r => ({ section, type: r.type, subject: r.subject, object: r.object, excerpt: r.excerpt, reason: r.reason })));
      aiStats.acceptedSamples.push(...accepted.slice(0, 12).map(r => ({ section, type: r.type, subject: r.subject, object: r.object, excerpt: r.excerpt, confidence: r.confidence })));
      for (const r of accepted) {
        const n = (name, type) => (type === 'record' || isRecordId(name) ? node('record', name) : node(['role', 'team', 'group', 'person', 'organisation'].includes(type) ? type : 'information', name));
        facts.push({ type: r.type, subject: n(r.subject, r.subjectType), object: n(r.object, r.objectType), attrs: { confidence: r.confidence }, status: 'ai_suggested', location: r.location,
          excerpt: r.excerpt, method: `ai:${ai.model}` });
      }
    }
  }
  const docNode = node('document', docRef);
  const fix = n => (n.key === 'document:(this document)' ? docNode : n);
  return { format: parsed.format, blocks: parsed.blocks.length, tables, fullText: parsed.blocks.map(b => b.text).join('\n').slice(0, 200_000), interpreters: [...new Set(interpreters)], narrativeBlocks: narrative.length, ai: aiStats,
    facts: facts.map(f => ({ ...f, subject: fix(f.subject), object: fix(f.object) })) };
}

// ---------------------------------------------------------------- state

/** The graph with effective statuses, conflicts and pending version changes. */
export function graphState(kstore, records = []) {
  const docs = kstore.documents();
  const current = new Set(docs.filter(d => d.current).map(d => `${d.doc_id}|${d.version}`));
  const nodes = new Map(kstore.nodes().map(n => [n.key, n]));
  const evidence = kstore.evidence();
  const decisions = kstore.decisions();
  const lastDecision = new Map();
  for (const d of decisions) lastDecision.set(d.relation_id, d);
  // Version changes: per document, what the current version adds or drops compared with the previous one.
  const changes = [];
  const pendingAdded = new Set(), pendingRemoved = new Set(), pendingAttrs = new Map();
  for (const docId of new Set(docs.map(d => d.doc_id))) {
    const versions = docs.filter(d => d.doc_id === docId && d.status === 'processed').sort((a, b) => (a.version_number ?? 0) - (b.version_number ?? 0) || a.processed_at.localeCompare(b.processed_at));
    if (versions.length < 2) continue;
    const cur = versions.find(v => v.current) ?? versions.at(-1), prev = versions.filter(v => v !== cur).at(-1);
    const accepted = decisions.some(d => d.action === 'accept_version' && d.detail?.docId === docId && d.detail?.version === cur.version);
    const attrsOf = v => { const m = new Map(); for (const e of evidence.filter(x => x.doc_id === docId && x.version === v.version)) m.set(e.relation_id, { ...(m.get(e.relation_id) ?? {}), ...(e.attrs ?? {}) }); return m; };
    const A = attrsOf(cur), B = attrsOf(prev);
    const added = [...A.keys()].filter(x => !B.has(x)), removed = [...B.keys()].filter(x => !A.has(x));
    // Attribute changes on a relationship both versions state (a new required-by date, exchange, scope …).
    const changed = [];
    for (const [id, at] of A) {
      const bt = B.get(id);
      if (!bt) continue;
      for (const k of new Set([...Object.keys(at), ...Object.keys(bt)])) if (!IGNORED_ATTRS.has(k) && JSON.stringify(at[k] ?? null) !== JSON.stringify(bt[k] ?? null)) changed.push({ relationId: id, attr: k, from: bt[k] ?? null, to: at[k] ?? null });
    }
    if (!added.length && !removed.length && !changed.length) continue;
    changes.push({ docId, fileName: cur.file_name, from: prev.version_number ?? prev.version, to: cur.version_number ?? cur.version, toVersion: cur.version, added, removed, changed, accepted });
    if (!accepted) { added.forEach(x => pendingAdded.add(x)); removed.forEach(x => pendingRemoved.add(x)); for (const c of changed) pendingAttrs.set(c.relationId, [...(pendingAttrs.get(c.relationId) ?? []), { ...c, docId, earlier: B.get(c.relationId) }]); }
  }
  const relations = kstore.relations().map(r => {
    const ev = evidence.filter(e => e.relation_id === r.id);
    const cur = ev.filter(e => current.has(`${e.doc_id}|${e.version}`));
    const base = cur.map(e => e.status).sort((x, y) => (RANK[y] ?? 0) - (RANK[x] ?? 0))[0] ?? null;
    const dec = lastDecision.get(r.id);
    let status = dec?.action === 'confirm' ? 'confirmed' : dec?.action === 'reject' ? 'rejected' : base ?? 'stale';
    const flags = [];
    if (pendingAdded.has(r.id) && status !== 'confirmed' && status !== 'rejected') status = 'pending_change';
    if (pendingRemoved.has(r.id) && !cur.length) { flags.push('removed in new version (pending review)'); if (status === 'stale') status = r.base_status; }
    if (status === 'confirmed' && !cur.length && !pendingRemoved.has(r.id)) flags.push('source changed since confirmation');
    const docsOf = new Set(cur.map(e => e.doc_id));
    if (docsOf.size > 1) flags.push(`corroborated by ${docsOf.size} documents`);
    // Attributes come from the current versions; while an attribute change is pending, the earlier value stays in force.
    let attrs = mergeAttrs([...(cur.length ? cur : ev).map(e => e.attrs), dec?.detail?.attrs ?? {}]);
    const pa = pendingAttrs.get(r.id);
    if (pa) { for (const c of pa) attrs[c.attr] = c.from; attrs = { ...attrs, pendingChange: pa.map(c => ({ attr: c.attr, from: c.from, to: c.to })) }; flags.push('attribute change pending review'); }
    return { id: r.id, type: r.type, subject: nodes.get(r.subject_key) ?? { key: r.subject_key, name: r.subject_key }, object: nodes.get(r.object_key) ?? { key: r.object_key, name: r.object_key },
      status, baseStatus: r.base_status, flags, attrs, evidence: ev.map(e => ({ ...e, current: current.has(`${e.doc_id}|${e.version}`) })), decision: dec ?? null };
  });
  // Conflicts: a one-answer slot with different answers from DIFFERENT documents (one document listing several is ambiguity).
  const conflicts = [];
  for (const [type, side] of Object.entries(FUNCTIONAL)) {
    const slots = new Map();
    for (const r of relations.filter(x => x.type === type && ['documented', 'imported', 'confirmed'].includes(x.status))) {
      const k = r[side].key;
      if (!slots.has(k)) slots.set(k, []);
      slots.get(k).push(r);
    }
    for (const [k, rs] of slots) {
      const answers = new Map(rs.map(r => [r.subject.key, r]));
      if (answers.size < 2) continue;
      const docSets = rs.map(r => new Set(r.evidence.filter(e => e.current).map(e => e.doc_id)));
      const sameDoc = docSets.some((a, i) => docSets.some((b, j) => i !== j && [...a].some(x => b.has(x))));
      if (sameDoc || rs.some(r => r.status === 'confirmed')) continue;
      conflicts.push({ type, slot: k, slotName: nodes.get(k)?.name ?? k, options: rs.map(r => ({ relationId: r.id, value: r.subject.name, documents: r.evidence.filter(e => e.current).map(e => `${e.file_name} (${e.location})`) })) });
      for (const r of rs) r.status = 'conflict';
    }
  }
  // Inferred engineering dependencies stated in the project's own records.
  for (const rec of records.filter(x => /inferred/i.test(x.dependencyBasis ?? ''))) {
    for (const dep of rec.dependsOn ?? []) {
      const id = relationIdOf('depends_on', `record:${rec.id}`, `record:${dep}`);
      const dec = lastDecision.get(id);
      const existing = relations.find(r => r.id === id);
      const status = dec?.action === 'confirm' ? 'confirmed' : dec?.action === 'reject' ? 'rejected' : 'inferred';
      if (existing) { if (!['confirmed', 'rejected'].includes(existing.status)) existing.flags.push('engineering inference in the project records'); continue; }
      relations.push({ id, type: 'depends_on', subject: { key: `record:${rec.id}`, type: 'record', name: rec.id }, object: { key: `record:${dep}`, type: 'record', name: dep }, status, baseStatus: 'inferred',
        flags: ['engineering inference in the project records'], attrs: { basis: rec.dependencyBasis }, decision: dec ?? null,
        evidence: [{ doc_id: `register:${rec._meta?.register ?? 'designInputs'}`, file_name: rec._meta?.fileName ?? 'Design Input Register', location: `${rec.id} › Dependency basis`, excerpt: `${rec.id} depends on ${dep} — basis: ${rec.dependencyBasis}`, method: 'register:dependency-basis', status: 'inferred', current: true }] });
    }
  }
  // Role ↔ group membership: never assumed. A role whose name matches a group ("Mechanical design lead" ~ "discipline
  // design leads") is only a candidate until a document states it or a person confirms it; until then nothing is inherited.
  const live = new Set(relations.filter(r => r.status !== 'rejected' && r.evidence.some(e => e.current)).flatMap(r => [r.subject.key, r.object.key]));
  const roles = [...nodes.values()].filter(n => n.type === 'role' && live.has(n.key));
  for (const g of [...nodes.values()].filter(n => n.type === 'group' && live.has(n.key))) {
    const head = groupHead(g.name);
    if (!head) continue;
    const singular = String(g.name).toLowerCase().replace(/s$/, '');
    for (const role of roles.filter(x => ![head, singular].includes(x.name.toLowerCase()) && x.name.toLowerCase().endsWith(head))) {
      const id = relationIdOf('member_of_group', role.key, g.key);
      if (relations.some(r => r.id === id)) continue;
      const dec = lastDecision.get(id);
      relations.push({ id, type: 'member_of_group', subject: role, object: g, status: dec?.action === 'confirm' ? 'confirmed' : dec?.action === 'reject' ? 'rejected' : 'inferred', baseStatus: 'inferred',
        flags: ['name similarity only: membership not established by a document'], attrs: {}, decision: dec ?? null,
        evidence: [{ doc_id: 'inference:name', file_name: 'Name comparison', location: `${role.name} ~ ${g.name}`, excerpt: `"${role.name}" ends with "${head}", the singular of the group "${g.name}"`, method: 'inferred:name-similarity', status: 'inferred', current: true }] });
    }
  }
  return { docs, nodes, relations, conflicts, changes, decisions };
}

const IGNORED_ATTRS = new Set(['confidence']);
/** Attributes from several sources: a stated value is never replaced by a blank one (a document without that column). */
const mergeAttrs = list => { const out = {}; for (const a of list) for (const [k, v] of Object.entries(a ?? {})) if (v !== null && v !== undefined && v !== '') out[k] = v; else if (!(k in out)) out[k] = v; return out; };
/** "discipline design leads" → "design lead"; "Package managers" → "package manager". */
function groupHead(name) {
  const words = String(name).toLowerCase().replace(/^(discipline|relevant|all|the)\s+/, '').split(/\s+/);
  const last = words.at(-1);
  if (!last || !last.endsWith('s')) return null;
  words[words.length - 1] = last.replace(/s$/, '');
  return words.join(' ');
}

export const usable = r => USABLE.has(r.status) || r.flags.includes('removed in new version (pending review)');

// ---------------------------------------------------------------- reconciliation against the project's records

const levelNorm = s => String(s ?? '').replace(/Level[ _]0?(\d)/gi, 'level $1').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Discrepancies between what the documents say and the project's current records (never applied automatically). */
export function discrepancies(state, records, { report = [], aliases = new Map() } = {}) {
  const byId = new Map(records.map(r => [r.id, r]));
  const out = [];
  const add = (category, recordId, docText, recordText, proposal, relation, evidence) => out.push({ id: sha(`${category}|${recordId}|${docText}`).slice(0, 12), category, recordId, document: docText, project: recordText, proposal, relationId: relation?.id ?? null, evidence });
  const ev = r => r.evidence.filter(e => e.current).map(e => `${e.file_name} · ${e.location}`).slice(0, 3);
  const reported = id => report.find(x => x.recordId === id);
  const recordNodes = [...state.nodes.values()].filter(n => n.type === 'record' && isRecordId(n.name));
  for (const n of recordNodes) {
    const rels = state.relations.filter(r => (r.object.key === n.key || r.subject.key === n.key) && r.evidence.some(e => e.current));
    if (!rels.length || n.attrs?.kind === 'rfi') continue;
    const rec = byId.get(n.name);
    const rep = reported(n.name);
    if (!rec) { add(/^merged into/i.test(rep?.correction ?? '') ? 'Merged deliverable reference' : 'Outdated reference', n.name, `Referenced in ${rels.length} relationship(s)`, 'Not in this project\'s records', rep ? rep.correction : 'Map to the current record or remove the reference', rels[0], ev(rels[0])); continue; }
    if (rep && rep.classification === 'Inconsistent with source data') add(n.name.startsWith('CL-') ? 'Replaced clash record' : 'Reference to a replaced record', n.name, `Refers to ${n.name} as the documents describe it`, `${n.name} was reconciled: ${rep.discrepancy}`, rep.correction, rels[0], ev(rels[0]));
    const a = n.attrs ?? {};
    const moreSpecific = a.title && rec.title && levelNorm(rec.title).startsWith(levelNorm(a.title)); // the record only adds detail
    if (a.title && rec.title && levelNorm(a.title) !== levelNorm(rec.title) && !moreSpecific) {
      const onlyLevel = String(a.title).replace(/Level[ _]0?(\d)/gi, 'L$1') !== String(rec.title).replace(/Level[ _]0?(\d)/gi, 'L$1') && levelNorm(a.title.replace(/level \d/i, '')) === levelNorm(rec.title.replace(/level_?0?\d/i, ''));
      add(onlyLevel ? 'Floor reference' : 'Changed description', n.name, a.title, rec.title, `Use "${rec.title}"`, rels[0], ev(rels[0]));
    } else if (a.title && rec.title && a.title !== rec.title && /Level \d/.test(a.title) && /Level_0\d/.test(rec.title)) {
      // A floor naming difference: settled by a VALIDATED location alias, otherwise reported (similar names are not assumed to be the same floor).
      const pair = floorPair(a.title, rec.title);
      const alias = pair && aliases.get(pair.key);
      add(alias ? 'Floor reference (validated alias)' : 'Floor reference', n.name, a.title, rec.title, alias ? `No change needed: "${pair.from}" = "${pair.to}" (alias validated by ${alias.by ?? 'an administrator'})` : `Validate the location alias "${pair?.from}" = "${pair?.to}", or use the IFC storey name in "${rec.title}"`, rels[0], ev(rels[0]));
      out.at(-1).aliasKey = pair?.key ?? null; out.at(-1).resolved = Boolean(alias);
    }
    if (a.acceptance && rec.acceptance && a.acceptance !== rec.acceptance) add('Outdated status', n.name, `Acceptance "${a.acceptance}"`, `Acceptance "${rec.acceptance}"${rec.accFileName ? ` (ACC file ${rec.accFileName} ${rec.accVersion})` : ''}`, `Keep the project record's "${rec.acceptance}"; update the document`, rels[0], ev(rels[0]));
  }
  // Status claims in prose that the project's evidence contradicts.
  for (const r of state.relations.filter(x => x.type === 'claims_status' && x.evidence.some(e => e.current))) {
    const rec = byId.get(r.object.name);
    if (!rec) continue;
    const claim = String(r.attrs.claim).toLowerCase();
    const actual = rec.status ?? rec.acceptance ?? null;
    if (claim === 'missing' && actual && !/missing/i.test(actual)) add('Incorrect missing claim', rec.id, `"${r.evidence[0]?.excerpt}"`, `${rec.id} is "${actual}"${rec.evidence ? `: ${rec.evidence}` : ''}`, `Do not apply: the project record (${rec._meta?.provenance ?? 'record'}) shows it exists; keep "${actual}"`, r, ev(r));
  }
  // Responsibility in the documents vs the owner field of the record.
  for (const r of state.relations.filter(x => x.type === 'responsible_for' && usable(x))) {
    const rec = byId.get(r.object.name);
    const owner = rec?.owner ?? rec?.assignee ?? null;
    if (rec && owner && norm(owner).toLowerCase() !== norm(r.subject.name).toLowerCase()) add('Conflicting responsibility', rec.id, `Responsible: ${r.subject.name}`, `Record owner: ${owner}`, 'Confirm which role is responsible', r, ev(r));
  }
  // Duplicate rows inside one document.
  for (const r of state.relations) {
    const perDoc = new Map();
    for (const e of r.evidence.filter(x => x.current)) perDoc.set(e.doc_id, [...(perDoc.get(e.doc_id) ?? []), e]);
    for (const [, es] of perDoc) if (es.length > 1 && new Set(es.map(e => e.location.replace(/ › table \d+/, ''))).size < es.length) add('Duplicate record', r.object.name, `${r.type} stated ${es.length} times in ${es[0].file_name}`, '—', 'Keep one', r, es.map(e => e.location));
  }
  return out;
}

/** "Level 2 plumbing layout" vs "Level_02 plumbing layout" → the alias pair "Level 2" = "Level_02". */
export function floorPair(docTitle, recordTitle) {
  const a = /\bLevel (\d+)\b/i.exec(docTitle ?? '')?.[0], b = /\bLevel_\d+\b/.exec(recordTitle ?? '')?.[0];
  return a && b ? { from: a, to: b, key: `${a.toLowerCase()}|${b.toLowerCase()}` } : null;
}

/** Location aliases the floor differences call for, with what the models say about each storey (elevations as stated, never assumed). */
export function locationAliases(items, decisions, storeys = []) {
  const last = new Map();
  for (const d of decisions.filter(x => String(x.relation_id).startsWith('alias:'))) last.set(d.relation_id.slice(6), d);
  const pairs = new Map();
  for (const d of items.filter(x => x.aliasKey)) {
    const [from, to] = [/\bLevel (\d+)\b/i.exec(d.document)?.[0], /\bLevel_\d+\b/.exec(d.project)?.[0]];
    const p = pairs.get(d.aliasKey) ?? { key: d.aliasKey, from, to, records: [] };
    p.records.push(d.recordId);
    pairs.set(d.aliasKey, p);
  }
  return [...pairs.values()].map(p => {
    const dec = last.get(p.key);
    const st = storeys.filter(s => String(s.name ?? '').toLowerCase() === p.to.toLowerCase());
    const elevations = [...new Set(st.map(s => s.elevation).filter(x => x !== null && x !== undefined))];
    return { ...p, status: dec?.action === 'validate_alias' ? 'validated' : dec?.action === 'reject_alias' ? 'rejected' : 'proposed', decidedBy: dec?.by ?? null, decidedAt: dec?.at ?? null, note: dec?.note ?? null,
      storeys: st.map(s => ({ model: s.model, name: s.name, elevation: s.elevation ?? null })),
      check: !st.length ? `No storey named ${p.to} in the converted models: check the drawings before validating.`
        : elevations.length > 1 ? `${p.to} has different elevations in different models (${elevations.join(' / ')} m): confirm the floor before validating.`
          : `${p.to} is in ${st.length} model(s)${elevations.length ? ` at ${elevations[0]} m` : ' (no elevation stated)'}. The documents call it "${p.from}". Validate only if they mean the same floor.` };
  });
}

// ---------------------------------------------------------------- responsibility

const kindOfRecord = (id, records) => records.find(r => r.id === id)?.kind ?? KIND_OF_PREFIX[String(id).split('-')[0]] ?? null;

/** People holding a role, with ambiguity / conflict / "Contact not established". */
export function peopleFor(state, roleName, { showContacts }) {
  const roleKey = `role:${norm(roleName).toLowerCase()}`;
  const rels = state.relations.filter(r => r.type === 'performs' && r.object.key === roleKey && ['documented', 'imported', 'confirmed', 'pending_change'].includes(r.status));
  const active = rels.filter(r => r.status !== 'pending_change');
  const pending = rels.filter(r => r.status === 'pending_change');
  const people = active.map(r => ({ name: r.subject.name, personId: r.subject.attrs?.personId ?? null, email: showContacts ? r.subject.attrs?.email ?? null : (r.subject.attrs?.email ? 'hidden (needs project administrator rights)' : null),
    simulated: /simulated/i.test(r.subject.attrs?.provenanceNote ?? '') || /\.example$/i.test(r.subject.attrs?.email ?? ''), relationId: r.id, sources: r.evidence.filter(e => e.current).map(e => `${e.file_name} · ${e.location}`) }));
  const docs = new Set(active.flatMap(r => r.evidence.filter(e => e.current).map(e => e.doc_id)));
  const status = !people.length ? 'not_established' : people.length === 1 ? 'assigned' : docs.size > 1 && active.every(r => r.evidence.filter(e => e.current).length === 1) ? 'conflict' : 'ambiguous';
  return { role: norm(roleName), status, people, pendingChange: pending.map(r => ({ name: r.subject.name, relationId: r.id })),
    note: status === 'not_established' ? 'Contact not established: no document assigns a person to this role.' : status === 'conflict' ? 'Documents name different people for this role; not resolved.' : status === 'ambiguous' ? `${people.length} people hold this role; choose by discipline or scope.` : null };
}

const relEvidence = r => ({ relationId: r.id, status: r.status, sources: r.evidence.filter(e => e.current).map(e => ({ document: e.file_name, location: e.location, excerpt: e.excerpt, method: e.method })) });

/** Who provides, owns, reviews, receives and escalates a record. */
export function resolveRecord(state, records, recordId, { showContacts = false } = {}) {
  const key = `record:${recordId}`;
  const rec = records.find(r => r.id === recordId) ?? null;
  const kind = rec?.kind ?? kindOfRecord(recordId, records);
  const on = type => state.relations.filter(r => r.type === type && r.object.key === key && r.status !== 'rejected');
  const roleView = (type, fallback = []) => {
    const rels = on(type);
    const fromDocs = rels.map(r => ({ role: r.subject.name, roleType: r.subject.type, status: r.status, evidence: relEvidence(r), contact: r.subject.type === 'role' && usable(r) ? peopleFor(state, r.subject.name, { showContacts }) : null }));
    return fromDocs.length ? fromDocs : fallback;
  };
  const registerRole = (label, value) => (value ? [{ role: value, roleType: 'role', status: 'register field', evidence: { sources: [{ document: rec?._meta?.fileName ?? 'project register', location: `${recordId} › ${label}`, excerpt: `${label}: ${value}`, method: 'register' }] }, contact: peopleFor(state, value, { showContacts }) }] : []);
  // The communication rule for this kind of record.
  const words = TRIGGER_WORDS[kind] ?? [];
  const rules = [...state.nodes.values()].filter(n => n.type === 'rule');
  const rule = rules.find(n => words.some(w => n.attrs?.trigger?.toLowerCase().includes(w))) ?? null;
  const routing = rule && /if blank,\s*([^;]+?)\s+for routing/i.exec(rule.attrs.firstContact ?? '')?.[1];
  let responsible = roleView('responsible_for', registerRole('Owner', rec?.owner ?? rec?.assignee ?? rec?.reviewer ?? null));
  if (!responsible.length && routing) responsible = [{ role: routing, roleType: 'role', status: 'routing rule', evidence: { sources: [{ document: 'communication rule', location: rule.name, excerpt: rule.attrs.firstContact, method: 'rule' }] }, contact: peopleFor(state, routing, { showContacts }) }];
  const providers = roleView('provides');
  const receivers = state.relations.filter(r => r.type === 'receives' && r.object.key === key && r.status !== 'rejected').map(r => ({ role: r.subject.name, status: r.status, receiverRecord: r.attrs.receiverRecord ?? null,
    exchange: r.attrs.exchange ?? null, requiredBy: r.attrs.requiredBy ?? null, evidence: relEvidence(r), contact: peopleFor(state, r.subject.name, { showContacts }) }));
  const escalationRoles = rule ? (rule.attrs.escalation ?? '').split(/\s*;\s*/).filter(Boolean) : [];
  const firstRole = providers[0]?.role ?? responsible[0]?.role ?? null;
  const reportsTo = firstRole ? state.relations.filter(r => r.type === 'reports_to' && r.subject.key === `role:${firstRole.toLowerCase()}` && usable(r)).map(r => ({ role: r.object.name, scope: r.attrs.scope ?? null, evidence: relEvidence(r) })) : [];
  const conflicts = state.conflicts.filter(c => c.slot === key);
  return {
    recordId, kind, title: rec?.title ?? rec?.name ?? rec?.item ?? null, exists: Boolean(rec),
    responsible, accountable: roleView('accountable_for'), approves: roleView('approves'), consulted: roleView('consulted_on'), informed: roleView('informed_of'),
    providers, receivers, reviewer: rec?.reviewer ?? rec?.approver ?? null,
    procedure: rule ? { trigger: rule.attrs.trigger, firstContact: rule.attrs.firstContact, escalation: rule.attrs.escalation, when: rule.attrs.when, source: rule.name } : null,
    escalation: escalationRoles.map(role => ({ role, contact: peopleFor(state, role, { showContacts }) })), reportsTo, conflicts,
  };
}

/** A role's view: responsibilities, information provided and received, deliverables, people, reporting line. */
export function roleProfile(state, roleName, { showContacts = false } = {}) {
  const key = `role:${norm(roleName).toLowerCase()}`;
  const of = types => state.relations.filter(r => types.includes(r.type) && r.subject.key === key && r.status !== 'rejected').map(r => ({ type: r.type, target: r.object.name, targetType: r.object.type, status: r.status, attrs: r.attrs, evidence: relEvidence(r) }));
  return { role: norm(roleName), contact: peopleFor(state, roleName, { showContacts }), responsibilities: of(['responsible_for', 'accountable_for', 'approves', 'consulted_on', 'informed_of', 'maintains', 'consolidates', 'coordinates', 'routes', 'reviews', 'produces', 'confirms']),
    reporting: reportingLines(state, key),
    provides: of(['provides']), receives: of(['receives']), requests: of(['requests', 'responds']),
    reportsTo: of(['reports_to']), reports: state.relations.filter(r => r.type === 'reports_to' && r.object.key === key && usable(r)).map(r => r.subject.name),
    escalationFor: of(['escalation_for', 'first_contact_for']).map(x => ({ ...x, trigger: state.nodes.get(`rule:${x.target.toLowerCase()}`)?.attrs?.trigger ?? x.target })),
    teams: state.relations.filter(r => r.type === 'role_in_team' && r.subject.key === key).map(r => r.object.name) };
}

const SCOPE = s => (/technical|design/i.test(s ?? '') ? 'technical' : /coordination|bim|issue/i.test(s ?? '') ? 'coordination' : 'not stated');

/** Reporting lines by scope: direct ones, and through a group only when the membership is established. Unknown is said. */
export function reportingLines(state, roleKey) {
  const usableOrConfirmed = r => usable(r);
  const lines = state.relations.filter(r => r.type === 'reports_to' && r.subject.key === roleKey && r.status !== 'rejected')
    .map(r => ({ to: r.object.name, scope: SCOPE(r.attrs.scope), status: r.status, via: null, relationId: r.id }));
  const groups = state.relations.filter(r => r.type === 'member_of_group' && r.subject.key === roleKey && r.status !== 'rejected')
    .map(r => ({ group: r.object.name, groupKey: r.object.key, status: r.status, established: usableOrConfirmed(r), relationId: r.id }));
  for (const g of groups.filter(x => x.established)) {
    for (const r of state.relations.filter(x => x.type === 'reports_to' && x.subject.key === g.groupKey && usable(x))) lines.push({ to: r.object.name, scope: SCOPE(r.attrs.scope), status: r.status, via: g.group, relationId: r.id });
  }
  const pendingGroups = groups.filter(g => !g.established);
  const unknown = !lines.length;
  return { technical: lines.filter(l => l.scope === 'technical'), coordination: lines.filter(l => l.scope === 'coordination'), notStated: lines.filter(l => l.scope === 'not stated'), groups, unknown,
    note: unknown ? `Reporting line not established: no document states who this role reports to${pendingGroups.length ? `; it may belong to ${pendingGroups.map(g => `"${g.group}"`).join(', ')}, but that membership is not established, so nothing is inherited` : ''}.` : null };
}

// ---------------------------------------------------------------- dependencies

/** Dependency edges: knowledge relations plus the project's own register links. `dependent → dependency`. */
export function dependencyEdges(state, records, { modelMappings = [] } = {}) {
  const edges = [];
  for (const r of state.relations.filter(x => x.type === 'depends_on' && x.status !== 'rejected')) edges.push({ from: r.subject.name, to: r.object.name, source: 'knowledge', status: r.status, relationId: r.id, label: r.attrs.exchange ?? null });
  for (const rec of records) {
    for (const d of rec.dependsOn ?? []) if (!edges.some(e => e.from === rec.id && e.to === d)) edges.push({ from: rec.id, to: d, source: 'register', status: 'register', label: 'depends on' });
    if (rec.kind === 'prerequisite') edges.push({ from: rec.activityId, to: rec.prerequisiteId, source: rec._meta?.register === 'knowledge' ? 'knowledge (confirmed)' : 'register', status: rec._meta?.register === 'knowledge' ? 'confirmed' : 'register', label: `${rec.gate}${rec.condition ? `: ${rec.condition}` : ''}` });
    if (rec.kind === 'activity') for (const p of rec.predecessors ?? []) if (!edges.some(e => e.from === rec.id && e.to === p)) edges.push({ from: rec.id, to: p, source: 'register', status: 'register', label: 'predecessor' });
    if (rec.kind === 'issue') for (const g of (rec.elementGuids ?? []).slice(0, 4)) edges.push({ from: rec.id, to: `IFC ${g}`, source: 'register', status: 'register', label: 'affects element' });
  }
  for (const m of modelMappings) edges.push({ from: m.activityId, to: `IFC ${m.code} (${m.globalIds?.length ?? 0} elements)`, source: 'confirmed mapping', status: 'confirmed', label: 'relates to elements' });
  return edges;
}

/** Upstream (what X needs) and downstream (what needs X), to a depth, as a focused graph. */
export function traverse(edges, start, { depth = 4 } = {}) {
  const walk = (dir) => {
    const seen = new Map([[start, 0]]), out = [];
    let frontier = [start];
    for (let d = 1; d <= depth && frontier.length; d += 1) {
      const next = [];
      for (const n of frontier) for (const e of edges.filter(x => (dir === 'up' ? x.from === n : x.to === n))) {
        out.push({ ...e, depth: d });
        const m = dir === 'up' ? e.to : e.from;
        if (!seen.has(m)) { seen.set(m, d); next.push(m); }
      }
      frontier = next;
    }
    return { edges: out, nodes: [...seen.keys()].filter(x => x !== start) };
  };
  return { start, upstream: walk('up'), downstream: walk('down') };
}

// ---------------------------------------------------------------- readiness

/** Records the engine should also see: confirmed dependencies as prerequisite links / upstream inputs. */
export function derivedRecords(state, records) {
  const byId = new Map(records.map(r => [r.id, r]));
  const out = [], patched = new Map();
  for (const r of state.relations.filter(x => x.type === 'depends_on' && x.status === 'confirmed')) {
    const dependent = byId.get(r.subject.name), dependency = byId.get(r.object.name);
    if (!dependent || !dependency) continue;
    const meta = { provenance: 'USER_CONFIRMED', register: 'knowledge', fileName: 'Project Knowledge (confirmed)', row: null, importedAt: r.decision?.at ?? null };
    if (dependent.kind === 'activity') {
      if (records.some(p => p.kind === 'prerequisite' && p.activityId === dependent.id && p.prerequisiteId === dependency.id)) continue;
      out.push({ kind: 'prerequisite', id: `KG-${r.id.slice(0, 8)}`, activityId: dependent.id, prerequisiteKind: dependency.kind, prerequisiteId: dependency.id,
        gate: r.decision?.detail?.gate ?? 'Advisory', condition: `Confirmed dependency${r.attrs.exchange ? `: ${r.attrs.exchange}` : ''}`, _meta: meta });
    } else if (['deliverable', 'designInput'].includes(dependent.kind) && dependency.kind === 'designInput' && !(dependent.dependsOn ?? []).includes(dependency.id)) {
      const base = patched.get(dependent.id) ?? { ...dependent, dependsOn: [...(dependent.dependsOn ?? [])] };
      base.dependsOn.push(dependency.id);
      patched.set(dependent.id, base);
    }
  }
  return { added: out, replaced: [...patched.values()] };
}
