/**
 * `node tools/pi-knowledge-export.mjs [--base http://localhost:5199] [--project riverside-vtt] [--zip <path>]`
 *
 * Phase 2.3 deliverables from a running server: the governance document inventory, the reconciliation against the
 * project's records, extraction counts, conflicts and suggestions, and every relationship with its evidence (JSON and
 * CSV). Read-only: it only calls GET routes.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const BASE = arg('--base', 'http://localhost:5199'), PROJECT = arg('--project', 'riverside-vtt');
const NAME = arg('--name', 'Project_Intelligence_Knowledge_Export');
const OUT = join(fileURLToPath(new URL('../.data/project-intelligence/knowledge-export/', import.meta.url)), NAME);
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (/^\d-.*\.(csv|json)$/.test(f)) rmSync(join(OUT, f)); // files this tool writes; other folders (e.g. demo evidence) are kept
const get = async p => { const r = await fetch(`${BASE}/api/project-intelligence/intel/knowledge${p}`, { headers: { 'x-pi-project': PROJECT } }); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.json(); };
const cell = v => { const s = v === null || v === undefined ? '' : Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (file, rows, cols = Object.keys(rows[0] ?? {})) => writeFileSync(join(OUT, file), `﻿${[cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n')}\n`);

const [docs, summary, queue, exp, org] = await Promise.all([get('/documents'), get('/summary'), get('/queue'), get('/export'), get('/organisation')]);
csv('1-document-inventory.csv', docs.documents.map(d => ({ document: d.file_name, category: d.categoryLabel ?? d.category, rule: d.rule, accItemId: d.doc_id, version: d.version_number, versionId: d.version, current: d.current, source: d.source, folder: d.stats?.folder,
  uploadedBy_notAuthor: d.stats?.uploadedBy, classification: d.classification, format: d.format, status: d.status, error: d.error, tablesRecognised: d.stats?.interpreters, paragraphs: d.stats?.narrativeBlocks,
  entities: d.stats?.entities, relationships: d.stats?.relationships, aiStatus: d.stats?.ai?.status, aiAccepted: d.stats?.ai?.accepted, aiRejected: d.stats?.ai?.rejected, processedAt: d.processed_at })));
csv('2-reconciliation-against-phase-2.2.csv', [...queue.outdated, ...queue.resolvedByAlias], ['category', 'recordId', 'document', 'project', 'proposal', 'aliasKey', 'resolved', 'evidence']);
csv('4-location-aliases.csv', queue.aliases.map(a => ({ documentsSay: a.from, modelsSay: a.to, status: a.status, deliverables: a.records, storeys: a.storeys.map(x => `${x.model} ${x.name}${x.elevation !== null ? ` ${x.elevation} m` : ''}`), check: a.check, decidedBy: a.decidedBy, decidedAt: a.decidedAt })));
if (queue.reviewPack) csv('5-prepared-review.csv', queue.reviewPack.items.map(i => ({ subject: i.subject, type: i.type, object: i.object, proposed: i.proposed, correction: i.correction ? JSON.stringify(i.correction) : '', reason: i.reason, statusNow: i.status, decision: i.decision ? `${i.decision.action} by ${i.decision.by} at ${i.decision.at}` : '', relationId: i.relationId, evidence: i.evidence.map(e => `${e.document} · ${e.location}: ${e.excerpt}`) })));
csv('9-audit-trail.csv', queue.audit.map(a => ({ at: a.at, action: a.action, item: a.relation_id, batch: a.detail?.batch ?? '', by: a.by, note: a.note, detail: a.detail ? JSON.stringify(a.detail) : '' })));
writeFileSync(join(OUT, '3-extraction-counts.json'), `${JSON.stringify(summary, null, 1)}\n`);
csv('5-conflicts.csv', queue.conflicts.flatMap(c => c.options.map(o => ({ type: c.type, slot: c.slotName, value: o.value, documents: o.documents }))), ['type', 'slot', 'value', 'documents']);
csv('5-validation-queue.csv', [
  ...queue.aiSuggested.map(x => ({ category: 'AI-suggested', subject: x.subject, type: x.type, object: x.object, status: x.status, evidence: x.evidence.map(e => `${e.document} · ${e.location}: ${e.excerpt}`) })),
  ...queue.memberships.map(x => ({ category: 'Group membership (not established)', subject: x.subject, type: x.type, object: x.object, status: x.status, evidence: x.evidence.map(e => `${e.document ?? e.file_name} · ${e.location}: ${e.excerpt}`) })),
  ...queue.aliases.filter(a => a.status === 'proposed').map(a => ({ category: 'Location alias (proposed)', subject: a.from, type: 'same floor as', object: a.to, status: a.status, evidence: a.check })),
  ...queue.inferred.map(x => ({ category: 'Unverified engineering dependency', subject: x.subject, type: x.type, object: x.object, status: x.status, evidence: x.evidence.map(e => `${e.document ?? e.file_name} · ${e.location}`) })),
  ...queue.missingContacts.map(x => ({ category: 'Missing contact', subject: x.role, type: '', object: '', status: '', evidence: x.note })),
  ...queue.ambiguous.map(x => ({ category: 'Ambiguous assignment', subject: x.role, type: 'performs', object: x.people, status: '', evidence: '' })),
]);
writeFileSync(join(OUT, '6-relationships.json'), `${JSON.stringify(exp, null, 1)}\n`);
csv('6-relationships.csv', exp.relationships.flatMap(r => (r.evidence.length ? r.evidence : [{}]).map(e => ({ id: r.id, type: r.type, subject: r.subject, subjectType: r.subjectType, object: r.object, objectType: r.objectType,
  status: r.status, flags: r.flags, document: e.document, accItemId: e.docId, versionId: e.version, versionNumber: e.versionNumber, location: e.location, excerpt: e.excerpt, method: e.method, extractedAt: e.extractedAt, currentVersion: e.current }))));
csv('7-organisation-people.csv', org.people.map(p => ({ name: p.name, roles: p.roles.map(r => r.role), teams: p.teams, simulated: p.simulated })));
csv('7-reporting-lines.csv', org.reporting);
csv('7-group-memberships.csv', org.memberships);
csv('7-governance-policies.csv', org.policies.map(p => ({ policy: p.policy, requires: p.requires, status: p.status, sources: p.sources.map(x => `${x.document} · ${x.location}: ${x.excerpt}`) })));
console.log(JSON.stringify({ documents: docs.documents.length, relationships: exp.relationships.length, conflicts: queue.conflicts.length, outdated: queue.outdated.length, aliases: queue.aliases.length, aiOpen: queue.aiSuggested.length }));
const zip = arg('--zip', null);
if (zip) { if (existsSync(zip)) rmSync(zip); execFileSync('zip', ['-qr', zip, NAME], { cwd: join(OUT, '..') }); console.log(`zip: ${zip}`); }
