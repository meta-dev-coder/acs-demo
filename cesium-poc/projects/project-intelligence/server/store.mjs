/**
 * Project Intelligence's own store: SQLite through `node:sqlite` (the repository's convention, as in
 * projects/construction/server/construction/db.mjs), in `.data/project-intelligence/pi.sqlite`.
 *
 * Everything is scoped to a Project Intelligence PROJECT (a workspace: a real project, a demonstration dataset or a
 * test dataset). No query reads across projects: `forProject(id)` returns the only interface to a project's data.
 *
 * - `projects`: one row per project (name, kind, time zone, linked ACC project, assessment defaults, saved views).
 * - `project_records`: every register record, keyed by (project, kind, stable ID), with its provenance, the register
 *   file and row it came from, a content hash (so a re-import of an unchanged row is a no-op) and timestamps.
 * - `project_imports`: one row per committed import (file, hash, counts, errors).
 * - `project_mappings`: confirmed MIDP ↔ ACC file mappings and activity ↔ IFC element mappings.
 * - `project_settings`: per-project settings.
 * - `rule_versions`: the project's readiness rule sets, every saved version kept (who, when, why).
 *
 * A store written before projects existed (tables `records`, `imports`, `mappings`, `settings`) is migrated once into
 * a project the caller names (migrateLegacy); the old tables are then dropped.
 */
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS project_records (
  project_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, provenance TEXT NOT NULL,
  register TEXT, file_name TEXT, row INTEGER, row_hash TEXT NOT NULL, import_id INTEGER,
  imported_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (project_id, kind, id));
CREATE TABLE IF NOT EXISTS project_imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, register TEXT NOT NULL, file_name TEXT NOT NULL, file_sha256 TEXT NOT NULL,
  provenance TEXT NOT NULL, imported_at TEXT NOT NULL, rows INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL,
  unchanged INTEGER NOT NULL, rejected INTEGER NOT NULL, errors TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS project_mappings (
  project_id TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, confirmed_by TEXT, confirmed_at TEXT NOT NULL, PRIMARY KEY (project_id, kind, key));
CREATE TABLE IF NOT EXISTS project_settings (project_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (project_id, key));
CREATE TABLE IF NOT EXISTS kg_documents (
  project_id TEXT NOT NULL, doc_id TEXT NOT NULL, version TEXT NOT NULL, version_number INTEGER, file_name TEXT NOT NULL, source TEXT NOT NULL,
  classification TEXT, format TEXT, sha256 TEXT, status TEXT NOT NULL, error TEXT, processed_at TEXT NOT NULL, config_key TEXT, stats TEXT, current INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (project_id, doc_id, version));
CREATE TABLE IF NOT EXISTS kg_nodes (project_id TEXT NOT NULL, key TEXT NOT NULL, type TEXT NOT NULL, name TEXT NOT NULL, attrs TEXT, PRIMARY KEY (project_id, key));
CREATE TABLE IF NOT EXISTS kg_relations (
  project_id TEXT NOT NULL, id TEXT NOT NULL, type TEXT NOT NULL, subject_key TEXT NOT NULL, object_key TEXT NOT NULL, base_status TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, id));
CREATE TABLE IF NOT EXISTS kg_evidence (
  project_id TEXT NOT NULL, relation_id TEXT NOT NULL, doc_id TEXT NOT NULL, version TEXT NOT NULL, version_number INTEGER, file_name TEXT NOT NULL, location TEXT NOT NULL,
  excerpt TEXT, method TEXT NOT NULL, status TEXT NOT NULL, attrs TEXT, extracted_at TEXT NOT NULL, PRIMARY KEY (project_id, relation_id, doc_id, version, location));
CREATE TABLE IF NOT EXISTS kg_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, relation_id TEXT NOT NULL, action TEXT NOT NULL, detail TEXT, note TEXT, by TEXT, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kg_ai_cache (key TEXT PRIMARY KEY, model TEXT, response TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rq_documents (project_id TEXT NOT NULL, doc_id TEXT NOT NULL, version TEXT NOT NULL, current INTEGER NOT NULL, data TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (project_id, doc_id, version));
CREATE TABLE IF NOT EXISTS rq_requirements (project_id TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, current INTEGER NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (project_id, id, rev));
CREATE TABLE IF NOT EXISTS rq_rules (project_id TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL, created_by TEXT, created_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT, note TEXT, PRIMARY KEY (project_id, id, version));
CREATE TABLE IF NOT EXISTS rq_mappings (project_id TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, by TEXT, at TEXT NOT NULL, PRIMARY KEY (project_id, id));
CREATE TABLE IF NOT EXISTS rq_runs (project_id TEXT NOT NULL, run_id TEXT NOT NULL, rule_id TEXT NOT NULL, rule_version INTEGER NOT NULL, cache_key TEXT NOT NULL, authoritative INTEGER NOT NULL, data TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (project_id, run_id));
CREATE TABLE IF NOT EXISTS rq_results (project_id TEXT NOT NULL, run_id TEXT NOT NULL, model TEXT NOT NULL, global_id TEXT NOT NULL, result TEXT NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS rq_results_run ON rq_results (project_id, run_id, result);
CREATE TABLE IF NOT EXISTS rq_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, at TEXT NOT NULL, by TEXT, action TEXT NOT NULL, item TEXT, detail TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS ask_conversations (project_id TEXT NOT NULL, session TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (project_id, session, id));
-- Phase 5.4: generated reports (one row per immutable revision), their export files, readiness snapshots, communication drafts
CREATE TABLE IF NOT EXISTS pi_reports (project_id TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL, template TEXT NOT NULL, title TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT, rights INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (project_id, id, revision));
CREATE TABLE IF NOT EXISTS pi_report_files (project_id TEXT NOT NULL, report_id TEXT NOT NULL, revision INTEGER NOT NULL, file_id TEXT NOT NULL, format TEXT NOT NULL, file_name TEXT NOT NULL, bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (project_id, file_id));
CREATE TABLE IF NOT EXISTS pi_snapshots (project_id TEXT NOT NULL, id TEXT NOT NULL, fingerprint TEXT NOT NULL, assessment_date TEXT, captured_at TEXT NOT NULL, captured_by TEXT, trigger TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (project_id, id));
CREATE TABLE IF NOT EXISTS pi_comm_drafts (project_id TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (project_id, id));
CREATE TABLE IF NOT EXISTS eq_documents (project_id TEXT NOT NULL, doc_id TEXT NOT NULL, version TEXT NOT NULL, current INTEGER NOT NULL, data TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (project_id, doc_id, version));
CREATE TABLE IF NOT EXISTS eq_items (project_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL, by TEXT, at TEXT NOT NULL, PRIMARY KEY (project_id, kind, id));
CREATE TABLE IF NOT EXISTS eq_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, at TEXT NOT NULL, by TEXT, action TEXT NOT NULL, item TEXT, detail TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS rule_versions (
  project_id TEXT NOT NULL, version INTEGER NOT NULL, rules TEXT NOT NULL, changed_by TEXT, changed_at TEXT NOT NULL, note TEXT,
  PRIMARY KEY (project_id, version));
`;

export const PROJECT_ID = /^[a-z0-9][a-z0-9-]{1,47}$/;
export const hashRow = data => createHash('sha256').update(JSON.stringify(data, Object.keys(data).sort())).digest('hex').slice(0, 32);

export function openStore(path, { now = () => new Date().toISOString() } = {}) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  const hasTable = name => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

  function transaction(fn) {
    db.exec('BEGIN');
    try { const result = fn(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  const p = {
    project: db.prepare('SELECT * FROM projects WHERE id = ?'),
    projects: db.prepare('SELECT * FROM projects ORDER BY created_at, id'),
    insertProject: db.prepare('INSERT INTO projects (id, data, created_at, updated_at) VALUES (?, ?, ?, ?)'),
    updateProject: db.prepare('UPDATE projects SET data = ?, updated_at = ? WHERE id = ?'),
    meta: db.prepare('SELECT value FROM meta WHERE key = ?'),
    setMeta: db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
  };
  const toProject = row => row && ({ ...JSON.parse(row.data), id: row.id, createdAt: row.created_at, updatedAt: row.updated_at });

  /** Project Knowledge (Phase 2.3): documents, graph, evidence and decisions of one project. */
  /** Requirement Intelligence (Phase 2.5.1): documents, requirements (revisions), rules (versions), mappings, runs, results, audit. */
  function requirementsOf(pid) {
    const j = v => (v ? JSON.parse(v) : null);
    const q = {
      docs: db.prepare('SELECT * FROM rq_documents WHERE project_id = ? ORDER BY doc_id, at'),
      putDoc: db.prepare('INSERT INTO rq_documents (project_id, doc_id, version, current, data, at) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(project_id, doc_id, version) DO UPDATE SET data = excluded.data, current = 1, at = excluded.at'),
      notCurrentDoc: db.prepare('UPDATE rq_documents SET current = 0 WHERE project_id = ? AND doc_id = ? AND version != ?'),
      reqs: db.prepare('SELECT * FROM rq_requirements WHERE project_id = ? ORDER BY id, rev'),
      putReq: db.prepare('INSERT INTO rq_requirements (project_id, id, rev, current, data, created_at) VALUES (?, ?, ?, 1, ?, ?)'),
      notCurrentReq: db.prepare('UPDATE rq_requirements SET current = 0 WHERE project_id = ? AND id = ?'),
      updReq: db.prepare('UPDATE rq_requirements SET data = ? WHERE project_id = ? AND id = ? AND rev = ?'),
      rules: db.prepare('SELECT * FROM rq_rules WHERE project_id = ? ORDER BY id, version'),
      putRule: db.prepare('INSERT INTO rq_rules (project_id, id, version, status, data, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      setRule: db.prepare('UPDATE rq_rules SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE project_id = ? AND id = ? AND version = ?'),
      updRuleData: db.prepare('UPDATE rq_rules SET data = ? WHERE project_id = ? AND id = ? AND version = ?'),
      maps: db.prepare('SELECT * FROM rq_mappings WHERE project_id = ? ORDER BY id'),
      putMap: db.prepare('INSERT INTO rq_mappings (project_id, id, data, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(project_id, id) DO UPDATE SET data = excluded.data, by = excluded.by, at = excluded.at'),
      runs: db.prepare('SELECT * FROM rq_runs WHERE project_id = ? ORDER BY at'),
      runByKey: db.prepare('SELECT * FROM rq_runs WHERE project_id = ? AND cache_key = ? AND authoritative = ? ORDER BY at DESC LIMIT 1'),
      putRun: db.prepare('INSERT INTO rq_runs (project_id, run_id, rule_id, rule_version, cache_key, authoritative, data, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
      putResult: db.prepare('INSERT INTO rq_results (project_id, run_id, model, global_id, result, data) VALUES (?, ?, ?, ?, ?, ?)'),
      results: db.prepare('SELECT * FROM rq_results WHERE project_id = ? AND run_id = ?'),
      resultsOf: db.prepare('SELECT * FROM rq_results WHERE project_id = ? AND run_id = ? AND result = ?'),
      audit: db.prepare('INSERT INTO rq_audit (project_id, at, by, action, item, detail, note) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      auditAll: db.prepare('SELECT * FROM rq_audit WHERE project_id = ? ORDER BY id DESC LIMIT 200'),
    };
    return {
      documents: () => q.docs.all(pid).map(d => ({ ...j(d.data), docId: d.doc_id, version: d.version, current: Boolean(d.current), at: d.at })),
      saveDocument: (docId, version, data) => transaction(() => { q.putDoc.run(pid, docId, version, JSON.stringify(data), now()); q.notCurrentDoc.run(pid, docId, version); }),
      requirements: () => q.reqs.all(pid).map(r => ({ ...j(r.data), id: r.id, rev: r.rev, current: Boolean(r.current), createdAt: r.created_at })),
      /** A new revision of a requirement (the earlier ones stay, not current). */
      addRequirement: (id, rev, data) => transaction(() => { q.notCurrentReq.run(pid, id); q.putReq.run(pid, id, rev, JSON.stringify(data), now()); }),
      retireRequirement: id => q.notCurrentReq.run(pid, id),
      updateRequirement: (id, rev, data) => q.updReq.run(JSON.stringify(data), pid, id, rev),
      rules: () => q.rules.all(pid).map(r => ({ ...j(r.data), id: r.id, version: r.version, status: r.status, createdBy: r.created_by, createdAt: r.created_at, decidedBy: r.decided_by, decidedAt: r.decided_at, note: r.note })),
      addRule: (id, version, status, data, by) => q.putRule.run(pid, id, version, status, JSON.stringify(data), by ?? null, now()),
      setRuleStatus: (id, version, status, by, note) => q.setRule.run(status, by ?? null, now(), note ?? null, pid, id, version),
      updateRuleData: (id, version, data) => q.updRuleData.run(JSON.stringify(data), pid, id, version),
      mappings: () => q.maps.all(pid).map(m => ({ ...j(m.data), id: m.id, by: m.by, at: m.at })),
      saveMapping: (id, data, by) => q.putMap.run(pid, id, JSON.stringify(data), by ?? null, now()),
      runs: () => q.runs.all(pid).map(r => ({ ...j(r.data), runId: r.run_id, ruleId: r.rule_id, ruleVersion: r.rule_version, cacheKey: r.cache_key, authoritative: Boolean(r.authoritative), at: r.at })),
      runByKey: (key, authoritative) => { const r = q.runByKey.get(pid, key, authoritative ? 1 : 0); return r ? { ...j(r.data), runId: r.run_id, ruleId: r.rule_id, ruleVersion: r.rule_version, cacheKey: r.cache_key, authoritative: Boolean(r.authoritative), at: r.at } : null; },
      saveRun: (run, results) => transaction(() => {
        const at = now();
        q.putRun.run(pid, run.runId, run.ruleId, run.ruleVersion, run.cacheKey, run.authoritative ? 1 : 0, JSON.stringify(run), at);
        for (const r of results) q.putResult.run(pid, run.runId, r.code, r.globalId, r.result, JSON.stringify(r));
        return at;
      }),
      results: (runId, result = null) => (result ? q.resultsOf.all(pid, runId, result) : q.results.all(pid, runId)).map(r => j(r.data)),
      audit: (action, item, { by = null, detail = null, note = null } = {}) => q.audit.run(pid, now(), by, action, item ?? null, detail ? JSON.stringify(detail) : null, note),
      auditTrail: () => q.auditAll.all(pid).map(a => ({ ...a, detail: j(a.detail) })),
    };
  }

  /** Equipment schedules (Phase 2.5.2): document versions with their extracted tables, and items (mappings, templates, matches, links, comparisons, profiles). */
  function equipmentOf(pid) {
    const j = v => (v ? JSON.parse(v) : null);
    const q = {
      docs: db.prepare('SELECT * FROM eq_documents WHERE project_id = ? ORDER BY doc_id, at'),
      putDoc: db.prepare('INSERT INTO eq_documents (project_id, doc_id, version, current, data, at) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(project_id, doc_id, version) DO UPDATE SET data = excluded.data, current = 1, at = excluded.at'),
      notCurrent: db.prepare('UPDATE eq_documents SET current = 0 WHERE project_id = ? AND doc_id = ? AND version <> ?'),
      items: db.prepare('SELECT * FROM eq_items WHERE project_id = ? AND kind = ? ORDER BY id'),
      item: db.prepare('SELECT * FROM eq_items WHERE project_id = ? AND kind = ? AND id = ?'),
      putItem: db.prepare('INSERT INTO eq_items (project_id, kind, id, status, data, by, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(project_id, kind, id) DO UPDATE SET status = excluded.status, data = excluded.data, by = excluded.by, at = excluded.at'),
      delItem: db.prepare('DELETE FROM eq_items WHERE project_id = ? AND kind = ? AND id = ?'),
      audit: db.prepare('INSERT INTO eq_audit (project_id, at, by, action, item, detail, note) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      auditAll: db.prepare('SELECT * FROM eq_audit WHERE project_id = ? ORDER BY id DESC LIMIT 300'),
    };
    const item = r => (r ? { ...j(r.data), id: r.id, status: r.status, by: r.by, at: r.at } : null);
    return {
      documents: () => q.docs.all(pid).map(d => ({ ...j(d.data), docId: d.doc_id, version: d.version, current: Boolean(d.current), at: d.at })),
      saveDocument: (docId, version, data) => transaction(() => { q.putDoc.run(pid, docId, version, JSON.stringify(data), now()); q.notCurrent.run(pid, docId, version); }),
      items: kind => q.items.all(pid, kind).map(item),
      item: (kind, id) => item(q.item.get(pid, kind, id)),
      saveItem: (kind, id, status, data, by) => q.putItem.run(pid, kind, id, status, JSON.stringify(data), by ?? null, now()),
      deleteItem: (kind, id) => q.delItem.run(pid, kind, id),
      audit: (action, item, { by = null, detail = null, note = null } = {}) => q.audit.run(pid, now(), by, action, item ?? null, detail ? JSON.stringify(detail) : null, note),
      auditTrail: () => q.auditAll.all(pid).map(a => ({ ...a, detail: j(a.detail) })),
    };
  }

  function knowledgeOf(pid) {
    const j = v => (v ? JSON.parse(v) : null);
    const k = {
      docs: db.prepare('SELECT * FROM kg_documents WHERE project_id = ? ORDER BY file_name, version_number'),
      doc: db.prepare('SELECT * FROM kg_documents WHERE project_id = ? AND doc_id = ? AND version = ?'),
      putDoc: db.prepare(`INSERT INTO kg_documents (project_id, doc_id, version, version_number, file_name, source, classification, format, sha256, status, error, processed_at, config_key, stats, current)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(project_id, doc_id, version) DO UPDATE SET version_number = excluded.version_number, file_name = excluded.file_name,
        classification = excluded.classification, format = excluded.format, sha256 = excluded.sha256, status = excluded.status, error = excluded.error, processed_at = excluded.processed_at,
        config_key = excluded.config_key, stats = excluded.stats, current = excluded.current`),
      notCurrent: db.prepare('UPDATE kg_documents SET current = 0 WHERE project_id = ? AND doc_id = ? AND version <> ?'),
      getNode: db.prepare('SELECT attrs FROM kg_nodes WHERE project_id = ? AND key = ?'),
      putNode: db.prepare('INSERT INTO kg_nodes (project_id, key, type, name, attrs) VALUES (?, ?, ?, ?, ?) ON CONFLICT(project_id, key) DO UPDATE SET name = excluded.name, attrs = excluded.attrs'),
      nodes: db.prepare('SELECT * FROM kg_nodes WHERE project_id = ?'),
      putRel: db.prepare('INSERT INTO kg_relations (project_id, id, type, subject_key, object_key, base_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(project_id, id) DO NOTHING'),
      rels: db.prepare('SELECT * FROM kg_relations WHERE project_id = ?'),
      putEv: db.prepare(`INSERT INTO kg_evidence (project_id, relation_id, doc_id, version, version_number, file_name, location, excerpt, method, status, attrs, extracted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(project_id, relation_id, doc_id, version, location) DO UPDATE SET excerpt = excluded.excerpt, attrs = excluded.attrs, extracted_at = excluded.extracted_at`),
      evs: db.prepare('SELECT * FROM kg_evidence WHERE project_id = ?'),
      delEvDoc: db.prepare('DELETE FROM kg_evidence WHERE project_id = ? AND doc_id = ? AND version = ?'),
      decide: db.prepare('INSERT INTO kg_decisions (project_id, relation_id, action, detail, note, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      decisions: db.prepare('SELECT * FROM kg_decisions WHERE project_id = ? ORDER BY id'),
      cacheGet: db.prepare('SELECT response FROM kg_ai_cache WHERE key = ?'),
      cachePut: db.prepare('INSERT INTO kg_ai_cache (key, model, response, at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET response = excluded.response, at = excluded.at'),
    };
    return {
      documents: () => k.docs.all(pid).map(d => ({ ...d, stats: j(d.stats), current: Boolean(d.current) })),
      document: (docId, version) => { const d = k.doc.get(pid, docId, version); return d ? { ...d, stats: j(d.stats), current: Boolean(d.current) } : null; },
      /** Records a processed document version; earlier versions of the same document stop being current. */
      saveDocument(d) {
        return transaction(() => {
          k.putDoc.run(pid, d.docId, d.version, d.versionNumber ?? null, d.fileName, d.source, d.classification ?? null, d.format ?? null, d.sha256 ?? null, d.status, d.error ?? null, now(), d.configKey ?? null, JSON.stringify(d.stats ?? {}), 1);
          k.notCurrent.run(pid, d.docId, d.version);
        });
      },
      /** Replaces the evidence one document version gives (re-extraction), creating nodes and relations as needed. */
      replaceEvidence(docId, version, facts) {
        return transaction(() => {
          k.delEvDoc.run(pid, docId, version);
          const at = now();
          for (const f of facts) {
            // Node attributes merge: a document that does not state a value (no such column) never blanks one another states.
            for (const n of [f.subject, f.object]) {
              const old = j(k.getNode.get(pid, n.key)?.attrs) ?? {};
              const merged = { ...old };
              for (const [key, v] of Object.entries(n.attrs ?? {})) if (v !== null && v !== undefined && v !== '') merged[key] = v; else if (!(key in merged)) merged[key] = v;
              k.putNode.run(pid, n.key, n.type, n.name, JSON.stringify(merged));
            }
            k.putRel.run(pid, f.relationId, f.type, f.subject.key, f.object.key, f.status, at);
            k.putEv.run(pid, f.relationId, docId, version, f.versionNumber ?? null, f.fileName, f.location, f.excerpt ?? null, f.method, f.status, JSON.stringify(f.attrs ?? {}), at);
          }
        });
      },
      nodes: () => k.nodes.all(pid).map(n => ({ ...n, attrs: j(n.attrs) ?? {} })),
      relations: () => k.rels.all(pid),
      evidence: () => k.evs.all(pid).map(e => ({ ...e, attrs: j(e.attrs) ?? {} })),
      decide: (relationId, action, { detail = null, note = null, by = null } = {}) => k.decide.run(pid, relationId, action, detail ? JSON.stringify(detail) : null, note, by, now()),
      decisions: () => k.decisions.all(pid).map(d => ({ ...d, detail: j(d.detail) })),
      cacheGet: key => { const r = k.cacheGet.get(key); return r ? JSON.parse(r.response) : null; },
      cachePut: (key, model, response) => k.cachePut.run(key, model, JSON.stringify(response), now()),
    };
  }

  function forProject(projectId) {
    if (!PROJECT_ID.test(String(projectId))) throw new TypeError(`Invalid project id "${projectId}".`);
    const pid = projectId;
    const q = {
      get: db.prepare('SELECT * FROM project_records WHERE project_id = ? AND kind = ? AND id = ?'),
      upsert: db.prepare(`INSERT INTO project_records (project_id, kind, id, data, provenance, register, file_name, row, row_hash, import_id, imported_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id, kind, id) DO UPDATE SET data = excluded.data, provenance = excluded.provenance, register = excluded.register,
          file_name = excluded.file_name, row = excluded.row, row_hash = excluded.row_hash, import_id = excluded.import_id,
          imported_at = excluded.imported_at, updated_at = excluded.updated_at`),
      touch: db.prepare('UPDATE project_records SET file_name = ?, row = ?, import_id = ?, imported_at = ? WHERE project_id = ? AND kind = ? AND id = ?'),
      all: db.prepare('SELECT * FROM project_records WHERE project_id = ? ORDER BY kind, id'),
      insertImport: db.prepare(`INSERT INTO project_imports (project_id, register, file_name, file_sha256, provenance, imported_at, rows, created, updated, unchanged, rejected, errors)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      imports: db.prepare('SELECT * FROM project_imports WHERE project_id = ? ORDER BY id DESC'),
      mapping: db.prepare('SELECT * FROM project_mappings WHERE project_id = ? AND kind = ? AND key = ?'),
      mappings: db.prepare('SELECT * FROM project_mappings WHERE project_id = ? AND kind = ? ORDER BY key'),
      setMapping: db.prepare(`INSERT INTO project_mappings (project_id, kind, key, data, confirmed_by, confirmed_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id, kind, key) DO UPDATE SET data = excluded.data, confirmed_by = excluded.confirmed_by, confirmed_at = excluded.confirmed_at`),
      deleteMapping: db.prepare('DELETE FROM project_mappings WHERE project_id = ? AND kind = ? AND key = ?'),
      setting: db.prepare('SELECT value FROM project_settings WHERE project_id = ? AND key = ?'),
      setSetting: db.prepare('INSERT INTO project_settings (project_id, key, value) VALUES (?, ?, ?) ON CONFLICT(project_id, key) DO UPDATE SET value = excluded.value'),
      rules: db.prepare('SELECT * FROM rule_versions WHERE project_id = ? ORDER BY version DESC LIMIT 1'),
      ruleHistory: db.prepare('SELECT * FROM rule_versions WHERE project_id = ? ORDER BY version DESC'),
      insertRules: db.prepare('INSERT INTO rule_versions (project_id, version, rules, changed_by, changed_at, note) VALUES (?, ?, ?, ?, ?, ?)'),
    };
    const toRecord = row => ({ ...JSON.parse(row.data), kind: row.kind, id: row.id,
      _meta: { provenance: row.provenance, register: row.register, fileName: row.file_name, row: row.row, importId: row.import_id, importedAt: row.imported_at, updatedAt: row.updated_at } });
    const toRules = row => row && { version: row.version, rules: JSON.parse(row.rules), changedBy: row.changed_by, changedAt: row.changed_at, note: row.note };

    return {
      path, projectId: pid,
      records: () => q.all.all(pid).map(toRecord),
      record: (kind, id) => { const row = q.get.get(pid, kind, id); return row ? toRecord(row) : null; },
      /** Classifies rows against the store without writing: created / updated / unchanged. */
      diff(kind, rows) {
        return rows.map(({ data }) => {
          const existing = q.get.get(pid, kind, data.id);
          const hash = hashRow(data);
          return { id: data.id, change: !existing ? 'created' : existing.row_hash === hash ? 'unchanged' : 'updated', previousProvenance: existing?.provenance ?? null };
        });
      },
      /** Upserts the rows of one register file in one transaction and records the import. Same ID → same record. */
      commit({ register, kind, fileName, fileSha256, provenance, rows, rejected = 0, errors = [] }) {
        return transaction(() => {
          const at = now();
          const changes = this.diff(kind, rows);
          const counts = { created: 0, updated: 0, unchanged: 0 };
          for (const change of changes) counts[change.change] += 1;
          const info = q.insertImport.run(pid, register, fileName, fileSha256, provenance, at, rows.length + rejected, counts.created, counts.updated, counts.unchanged, rejected, JSON.stringify(errors.slice(0, 200)));
          const importId = Number(info.lastInsertRowid);
          rows.forEach(({ data, row }, i) => {
            if (changes[i].change === 'unchanged') q.touch.run(fileName, row, importId, at, pid, kind, data.id);
            else q.upsert.run(pid, kind, data.id, JSON.stringify(data), rows[i].provenance ?? provenance, register, fileName, row, hashRow(data), importId, at, at);
          });
          return { importId, importedAt: at, ...counts, rejected };
        });
      },
      imports: () => q.imports.all(pid).map(row => ({ ...row, errors: JSON.parse(row.errors) })),
      deleteWhere(provenance) {
        return transaction(() => {
          const removed = Number(db.prepare('DELETE FROM project_records WHERE project_id = ? AND provenance = ?').run(pid, provenance).changes);
          db.prepare('DELETE FROM project_imports WHERE project_id = ? AND provenance = ?').run(pid, provenance);
          return removed;
        });
      },
      mapping: (kind, key) => { const row = q.mapping.get(pid, kind, key); return row ? { ...JSON.parse(row.data), confirmedBy: row.confirmed_by, confirmedAt: row.confirmed_at } : null; },
      mappings: kind => q.mappings.all(pid, kind).map(row => ({ key: row.key, ...JSON.parse(row.data), confirmedBy: row.confirmed_by, confirmedAt: row.confirmed_at })),
      setMapping: (kind, key, data, confirmedBy) => { q.setMapping.run(pid, kind, key, JSON.stringify(data), confirmedBy ?? null, now()); },
      deleteMapping: (kind, key) => Number(q.deleteMapping.run(pid, kind, key).changes),
      setting: key => q.setting.get(pid, key)?.value ?? null,
      setSetting: (key, value) => q.setSetting.run(pid, key, String(value)),
      /** Ask the Twin conversations of one session in this project (isolated by project AND session). */
      askConversation: session => { const r = db.prepare('SELECT * FROM ask_conversations WHERE project_id = ? AND session = ? ORDER BY updated_at DESC LIMIT 1').get(pid, session); return r ? JSON.parse(r.data) : null; },
      askConversationById: (session, id) => { const r = db.prepare('SELECT * FROM ask_conversations WHERE project_id = ? AND session = ? AND id = ?').get(pid, session, id); return r ? JSON.parse(r.data) : null; },
      saveAskConversation: (session, id, data) => db.prepare('INSERT INTO ask_conversations (project_id, session, id, data, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(project_id, session, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').run(pid, session, id, JSON.stringify(data), now()),
      deleteAskConversations: session => db.prepare('DELETE FROM ask_conversations WHERE project_id = ? AND session = ?').run(pid, session),
      // ---- Phase 5.4 reports (immutable revisions), files, readiness snapshots, communication drafts
      reports: {
        latest: id => { const r = db.prepare('SELECT * FROM pi_reports WHERE project_id = ? AND id = ? ORDER BY revision DESC LIMIT 1').get(pid, id); return r ? { ...JSON.parse(r.data), revision: r.revision, createdAt: r.created_at, createdBy: r.created_by, rights: Boolean(r.rights) } : null; },
        revision: (id, rev) => { const r = db.prepare('SELECT * FROM pi_reports WHERE project_id = ? AND id = ? AND revision = ?').get(pid, id, rev); return r ? { ...JSON.parse(r.data), revision: r.revision, createdAt: r.created_at, createdBy: r.created_by, rights: Boolean(r.rights) } : null; },
        revisions: id => db.prepare('SELECT revision, title, created_at, created_by FROM pi_reports WHERE project_id = ? AND id = ? ORDER BY revision').all(pid, id).map(r => ({ revision: r.revision, title: r.title, createdAt: r.created_at, createdBy: r.created_by })),
        save: (report, by, rights) => db.prepare('INSERT INTO pi_reports (project_id, id, revision, template, title, data, created_at, created_by, rights) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(pid, report.id, report.revision, report.template, report.title, JSON.stringify(report), now(), by ?? null, rights ? 1 : 0),
        list: () => db.prepare('SELECT id, MAX(revision) AS revision FROM pi_reports WHERE project_id = ? GROUP BY id ORDER BY MAX(created_at) DESC LIMIT 200').all(pid).map(r => r.id),
        addFile: f => db.prepare('INSERT INTO pi_report_files (project_id, report_id, revision, file_id, format, file_name, bytes, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(pid, f.reportId, f.revision, f.fileId, f.format, f.fileName, f.bytes, f.sha256, now()),
        files: (id, rev = null) => (rev === null ? db.prepare('SELECT * FROM pi_report_files WHERE project_id = ? AND report_id = ? ORDER BY created_at').all(pid, id) : db.prepare('SELECT * FROM pi_report_files WHERE project_id = ? AND report_id = ? AND revision = ? ORDER BY created_at').all(pid, id, rev)).map(r => ({ fileId: r.file_id, reportId: r.report_id, revision: r.revision, format: r.format, fileName: r.file_name, bytes: r.bytes, sha256: r.sha256, createdAt: r.created_at })),
        file: fileId => { const r = db.prepare('SELECT * FROM pi_report_files WHERE project_id = ? AND file_id = ?').get(pid, fileId); return r ? { fileId: r.file_id, reportId: r.report_id, revision: r.revision, format: r.format, fileName: r.file_name, bytes: r.bytes, sha256: r.sha256, createdAt: r.created_at } : null; },
      },
      snapshots: {
        save: s => db.prepare('INSERT INTO pi_snapshots (project_id, id, fingerprint, assessment_date, captured_at, captured_by, trigger, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(pid, s.id, s.fingerprint, s.assessmentDate ?? null, s.capturedAt, s.capturedBy ?? null, s.trigger, JSON.stringify(s)),
        list: () => db.prepare('SELECT data FROM pi_snapshots WHERE project_id = ? ORDER BY captured_at').all(pid).map(r => JSON.parse(r.data)),
        byFingerprint: fp => { const r = db.prepare('SELECT data FROM pi_snapshots WHERE project_id = ? AND fingerprint = ? ORDER BY captured_at DESC LIMIT 1').get(pid, fp); return r ? JSON.parse(r.data) : null; },
        get: id => { const r = db.prepare('SELECT data FROM pi_snapshots WHERE project_id = ? AND id = ?').get(pid, id); return r ? JSON.parse(r.data) : null; },
        prune: keep => db.prepare('DELETE FROM pi_snapshots WHERE project_id = ? AND id NOT IN (SELECT id FROM pi_snapshots WHERE project_id = ? ORDER BY captured_at DESC LIMIT ?)').run(pid, pid, keep),
      },
      commDrafts: {
        get: id => { const r = db.prepare('SELECT data FROM pi_comm_drafts WHERE project_id = ? AND id = ?').get(pid, id); return r ? JSON.parse(r.data) : null; },
        list: () => db.prepare('SELECT data FROM pi_comm_drafts WHERE project_id = ? ORDER BY updated_at DESC LIMIT 200').all(pid).map(r => JSON.parse(r.data)),
        save: d => db.prepare('INSERT INTO pi_comm_drafts (project_id, id, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').run(pid, d.id, JSON.stringify(d), now()),
      },
      /** The current rule set ({version, rules, changedBy, changedAt, note}) or null when the project has none saved. */
      rules: () => toRules(q.rules.get(pid)),
      ruleHistory: () => q.ruleHistory.all(pid).map(toRules),
      knowledge: knowledgeOf(pid),
      requirements: requirementsOf(pid),
      equipment: equipmentOf(pid),
      /** Saves a new rule-set version (never overwrites one). Returns the new version number. */
      saveRules(rules, changedBy, note) {
        return transaction(() => {
          const version = (q.rules.get(pid)?.version ?? 0) + 1;
          q.insertRules.run(pid, version, JSON.stringify({ ...rules, version }), changedBy ?? null, now(), note ?? null);
          return version;
        });
      },
    };
  }

  return {
    path,
    forProject,
    projects: () => p.projects.all().map(toProject),
    project: id => toProject(p.project.get(id)),
    /** Creates or updates a project's descriptive data (id is immutable). */
    saveProject(project) {
      if (!PROJECT_ID.test(String(project.id))) throw new TypeError(`Invalid project id "${project.id}".`);
      const { id, createdAt, updatedAt, ...data } = project;
      const at = now();
      if (p.project.get(id)) p.updateProject.run(JSON.stringify(data), at, id); else p.insertProject.run(id, JSON.stringify(data), at, at);
      return toProject(p.project.get(id));
    },
    /** Removes a project and everything scoped to it. */
    deleteProject(id) {
      return transaction(() => {
        for (const table of ['project_records', 'project_imports', 'project_mappings', 'project_settings', 'rule_versions', 'kg_documents', 'kg_nodes', 'kg_relations', 'kg_evidence', 'kg_decisions', 'rq_documents', 'rq_requirements', 'rq_rules', 'rq_mappings', 'rq_runs', 'rq_results', 'rq_audit', 'eq_documents', 'eq_items', 'eq_audit', 'ask_conversations', 'pi_reports', 'pi_report_files', 'pi_snapshots', 'pi_comm_drafts']) db.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(id);
        return Number(db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes) > 0;
      });
    },
    meta: key => p.meta.get(key)?.value ?? null,
    setMeta: (key, value) => (value === null ? db.prepare('DELETE FROM meta WHERE key = ?').run(key) : p.setMeta.run(key, String(value))),
    /** Records in a pre-project store, by provenance ({} when there is none). */
    legacyProvenance() {
      if (!hasTable('records')) return null;
      return Object.fromEntries(db.prepare('SELECT provenance, COUNT(*) AS n FROM records GROUP BY provenance').all().map(r => [r.provenance, Number(r.n)]));
    },
    /** Moves a pre-project store's data into `projectId` (which must exist) and drops the old tables. */
    migrateLegacy(projectId) {
      return transaction(() => {
        const moved = {};
        if (hasTable('records')) moved.records = Number(db.prepare(`INSERT OR IGNORE INTO project_records SELECT ?, kind, id, data, provenance, register, file_name, row, row_hash, import_id, imported_at, updated_at FROM records`).run(projectId).changes);
        if (hasTable('imports')) moved.imports = Number(db.prepare(`INSERT INTO project_imports (project_id, register, file_name, file_sha256, provenance, imported_at, rows, created, updated, unchanged, rejected, errors)
          SELECT ?, register, file_name, file_sha256, provenance, imported_at, rows, created, updated, unchanged, rejected, errors FROM imports ORDER BY id`).run(projectId).changes);
        if (hasTable('mappings')) moved.mappings = Number(db.prepare('INSERT OR IGNORE INTO project_mappings SELECT ?, kind, key, data, confirmed_by, confirmed_at FROM mappings').run(projectId).changes);
        if (hasTable('settings')) moved.settings = Number(db.prepare('INSERT OR IGNORE INTO project_settings SELECT ?, key, value FROM settings').run(projectId).changes);
        for (const table of ['records', 'imports', 'mappings', 'settings']) if (hasTable(table)) db.exec(`DROP TABLE ${table}`);
        return moved;
      });
    },
    close: () => db.close(),
  };
}
