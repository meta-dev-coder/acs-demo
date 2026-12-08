/**
 * Deterministic interpretation of governance TABLES (Phase 2.3).
 *
 * Each interpreter is recognised by its header SIGNATURE (with synonyms), never by file name, so another project's
 * "Owner / Approver" matrix or "Staff ID / Position / Department" directory is read the same way. Every fact keeps
 * the row it came from and a verbatim excerpt of that row. Status: 'documented' for governance tables (an explicit
 * statement in a document), 'imported' for register-like tables (MIDP / TIDP rows).
 *
 * Fact shape: { type, subject: {type, key, name}, object: {type, key, name}, attrs, location, excerpt, status }
 */
export const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const key = s => norm(s).toLowerCase();
/**
 * Record identifiers: upper-case segments joined by "-", "_" or "." (DEL-025, HC-MEP-SCH-0001, TQ.007) or a letter
 * prefix with digits as Primavera uses (A1010). Names with lower-case letters are never record ids.
 */
const RECORD_ID = /^(?:[A-Z][A-Z0-9]{0,9}(?:[-_.][A-Z0-9]{1,10}){1,5}|[A-Z]{1,3}\d{3,8})$/;
export const isRecordId = s => RECORD_ID.test(norm(s));
const split = s => norm(s).split(/\s*;\s*/).map(norm).filter(Boolean);

export const node = (type, name) => ({ type, key: `${type}:${type === 'record' ? norm(name) : key(name)}`, name: norm(name) });
const roleOrGroup = name => (/\b(leads|managers|engineers|modellers|coordinators)\b/i.test(name) ? node('group', name) : node('role', name));

/** Column lookup by synonyms (case-insensitive, exact or prefix). */
function columns(header, spec) {
  const h = header.map(x => ({ raw: x, k: key(x) }));
  const out = {};
  for (const [name, synonyms] of Object.entries(spec)) {
    const col = h.find(x => synonyms.includes(x.k)) ?? h.find(x => synonyms.some(s => s.length > 3 && x.k.startsWith(s)));
    if (col) out[name] = col.raw;
  }
  return out;
}
const excerptOf = cells => Object.entries(cells).filter(([, v]) => norm(v)).map(([k, v]) => `${k}: ${norm(v)}`).join('; ');

const INTERPRETERS = [
  {
    id: 'contact-directory', label: 'Contact directory', status: 'documented',
    spec: { role: ['role', 'position', 'job title', 'project role'], name: ['display name', 'name', 'contact name', 'person', 'full name'], team: ['team', 'department', 'organisation unit', 'unit'],
      email: ['email placeholder', 'email', 'e-mail', 'mail'], id: ['person id', 'staff id', 'contact id', 'id'], provenance: ['provenance', 'source'] },
    match: c => c.role && c.name && (c.email || c.id),
    facts(c, { cells }) {
      const role = norm(cells[c.role]), name = norm(cells[c.name]), team = norm(cells[c.team] ?? '');
      const out = [];
      if (role && team) out.push({ type: 'role_in_team', subject: node('role', role), object: node('team', team) });
      if (!name) return out;
      const person = { type: 'person', key: `person:${norm(cells[c.id] ?? '') || key(name)}`, name, attrs: { personId: norm(cells[c.id] ?? '') || null, email: norm(cells[c.email] ?? '') || null, provenanceNote: norm(cells[c.provenance] ?? '') || null } };
      if (role) out.push({ type: 'performs', subject: person, object: node('role', role) });
      if (team) out.push({ type: 'member_of', subject: person, object: node('team', team) });
      return out;
    },
  },
  {
    id: 'responsibility-matrix', label: 'Responsibility matrix (RACI)', status: 'documented',
    spec: { records: ['record ids', 'record(s)', 'records', 'record', 'item', 'items', 'deliverable(s)', 'work item'], r: ['responsible', 'r', 'owner'], a: ['accountable', 'a'],
      approver: ['approver', 'approved by'], c: ['consulted', 'c'], i: ['informed', 'i'] },
    match: c => c.records && c.r && (c.a || c.approver || c.c || c.i),
    facts(c, { cells }) {
      const out = [];
      for (const rec of split(cells[c.records]).filter(isRecordId)) {
        for (const [col, type] of [['r', 'responsible_for'], ['a', 'accountable_for'], ['approver', 'approves'], ['c', 'consulted_on'], ['i', 'informed_of']]) {
          if (c[col]) for (const role of split(cells[c[col]])) out.push({ type, subject: roleOrGroup(role), object: node('record', rec) });
        }
      }
      return out;
    },
  },
  {
    id: 'interface-matrix', label: 'Design interface matrix', status: 'documented',
    spec: { id: ['interface id', 'interface', 'id'], from: ['provider record', 'from record', 'source record', 'provided item'], to: ['receiver record', 'to record', 'target record', 'receiving item'],
      providerRole: ['provider role', 'provided by', 'provider'], receiverRole: ['receiver role', 'received by', 'receiver'], date: ['provider required date', 'required date', 'needed by', 'due date', 'date'],
      exchange: ['information exchange', 'information', 'exchange', 'description'] },
    match: c => c.from && c.to,
    facts(c, { cells }) {
      const from = norm(cells[c.from]), to = norm(cells[c.to]);
      if (!isRecordId(from) || !isRecordId(to)) return [];
      const attrs = { interfaceId: norm(cells[c.id] ?? '') || null, requiredBy: norm(cells[c.date] ?? '') || null, exchange: norm(cells[c.exchange] ?? '') || null };
      const out = [{ type: 'depends_on', subject: node('record', to), object: node('record', from), attrs }];
      if (c.providerRole && norm(cells[c.providerRole])) out.push({ type: 'provides', subject: roleOrGroup(cells[c.providerRole]), object: node('record', from), attrs });
      if (c.receiverRole && norm(cells[c.receiverRole])) out.push({ type: 'receives', subject: roleOrGroup(cells[c.receiverRole]), object: node('record', from), attrs: { ...attrs, receiverRecord: to } });
      return out;
    },
  },
  {
    id: 'communication-matrix', label: 'Communication and escalation matrix', status: 'documented',
    spec: { trigger: ['trigger', 'situation', 'event', 'issue type'], first: ['first contact', 'contact', 'first point of contact', 'notify'], escalation: ['escalation', 'escalate to', 'escalation contact'], when: ['when', 'condition', 'escalate when'] },
    match: c => c.trigger && c.first && c.escalation,
    facts(c, { cells }) {
      const trigger = norm(cells[c.trigger]);
      if (!trigger) return [];
      const rule = { type: 'rule', key: `rule:${key(trigger)}`, name: trigger, attrs: { trigger, firstContact: norm(cells[c.first]), escalation: norm(cells[c.escalation]), when: norm(cells[c.when] ?? '') || null } };
      const out = [{ type: 'defines_rule', subject: node('document', '(this document)'), object: rule }];
      for (const r of split(cells[c.escalation])) out.push({ type: 'escalation_for', subject: roleOrGroup(r), object: rule });
      const first = norm(cells[c.first]);
      // Generic references ("Responsible package manager", "Provider role in interface matrix") name no specific role.
      if (!/\b(role in|if blank|reviewer role|provider role)\b|^responsible\b/i.test(first)) for (const r of split(first)) out.push({ type: 'first_contact_for', subject: roleOrGroup(r), object: rule });
      return out;
    },
  },
  {
    id: 'organisation', label: 'Organisation / reporting lines', status: 'documented',
    spec: { who: ['role / group', 'role', 'position', 'role/group'], to: ['reports or escalates to', 'reports to', 'line manager', 'escalates to', 'reports or escalates'] },
    match: c => c.who && c.to,
    facts(c, { cells }) {
      const out = [];
      const targets = norm(cells[c.to]);
      if (/not assigned/i.test(targets)) return [];
      // "BIM manager (coordination); discipline design lead (technical)" → two lines, each with its scope.
      const tos = split(targets).map(t => { const m = /^(.*?)\s*\(([^)]+)\)$/.exec(t); return m ? { name: m[1], scope: m[2] } : { name: t, scope: null }; });
      for (const who of split(cells[c.who])) for (const t of tos) out.push({ type: 'reports_to', subject: roleOrGroup(who), object: roleOrGroup(t.name), attrs: { scope: t.scope } });
      return out;
    },
  },
  {
    id: 'rfi-register', label: 'RFI register', status: 'documented',
    spec: { id: ['rfi id', 'rfi', 'request id'], input: ['related input', 'input', 'related record', 'record'], requester: ['requester role', 'requester', 'raised by'], respondent: ['respondent role', 'respondent', 'assigned to'],
      request: ['request', 'question', 'description'], raised: ['raised date', 'raised', 'date raised'], status: ['status'] },
    match: c => c.id && c.requester && c.respondent,
    facts(c, { cells }) {
      const id = norm(cells[c.id]);
      if (!id) return [];
      const rfi = { type: 'record', key: `record:${id}`, name: id, attrs: { kind: 'rfi', request: norm(cells[c.request] ?? ''), raised: norm(cells[c.raised] ?? '') || null, status: norm(cells[c.status] ?? '') || null } };
      const out = [{ type: 'requests', subject: roleOrGroup(cells[c.requester]), object: rfi }, { type: 'responds', subject: roleOrGroup(cells[c.respondent]), object: rfi }];
      const input = norm(cells[c.input] ?? '');
      if (isRecordId(input)) out.push({ type: 'concerns', subject: rfi, object: node('record', input) });
      return out;
    },
  },
  {
    id: 'requirements', label: 'Information requirements', status: 'documented',
    spec: { id: ['id', 'requirement id', 'ref'], requirement: ['requirement', 'information requirement'], evidence: ['evidence', 'acceptance evidence', 'verification'] },
    match: c => c.id && c.requirement && c.evidence,
    facts(c, { cells }) {
      const id = norm(cells[c.id]);
      return id ? [{ type: 'defines_requirement', subject: node('document', '(this document)'), object: { type: 'requirement', key: `requirement:${id}`, name: id, attrs: { text: norm(cells[c.requirement]), evidence: norm(cells[c.evidence]) } } }] : [];
    },
  },
  {
    id: 'delivery-plan', label: 'Delivery plan (MIDP / TIDP)', status: 'imported',
    spec: { id: ['deliverable id', 'deliverable ref'], title: ['deliverable', 'title', 'deliverable name'], owner: ['responsible owner (role)', 'owner', 'responsible role'], team: ['responsible team', 'task team'],
      depends: ['depends on (design inputs)', 'depends on', 'dependencies'], acceptance: ['acceptance status', 'status'], need: ['site need date'], due: ['contractual due date', 'due date'], file: ['expected acc file name', 'file name'],
      discipline: ['discipline'] },
    match: c => c.id && c.title && (c.owner || c.team),
    facts(c, { cells }) {
      const id = norm(cells[c.id]);
      if (!isRecordId(id)) return [];
      const rec = { type: 'record', key: `record:${id}`, name: id, attrs: { kind: 'deliverable', title: norm(cells[c.title]), acceptance: norm(cells[c.acceptance] ?? '') || null,
        siteNeedDate: norm(cells[c.need] ?? '') || null, dueDate: norm(cells[c.due] ?? '') || null, discipline: norm(cells[c.discipline] ?? '') || null, expectedFile: norm(cells[c.file] ?? '') || null } };
      const out = [];
      if (c.team && norm(cells[c.team])) out.push({ type: 'produces', subject: node('team', cells[c.team]), object: rec });
      if (c.owner && norm(cells[c.owner])) out.push({ type: 'responsible_for', subject: roleOrGroup(cells[c.owner]), object: rec });
      for (const d of split(cells[c.depends] ?? '').filter(isRecordId)) out.push({ type: 'depends_on', subject: rec, object: node('record', d) });
      if (!out.length) out.push({ type: 'listed_in', subject: rec, object: node('document', '(this document)') });
      return out;
    },
  },
  {
    // A copy of a project register (schedule, reviews, issues, …): recognised so it is not misread; no relations taken.
    id: 'register-copy', label: 'Project register (reference copy)', status: 'reference',
    spec: { activity: ['activity id'], start: ['planned start'], review: ['review id'], issue: ['issue id'], po: ['po / item id'], input: ['input id'], finding: ['finding id'], task: ['task id'], map: ['mapping id'] },
    match: c => (c.activity && c.start) || c.review || c.issue || c.po || c.input || c.finding || c.task || c.map,
    facts: () => [],
  },
];
// Order matters: a delivery plan also has an owner column; the RACI signature is checked before it.
const ORDER = ['register-copy', 'contact-directory', 'responsibility-matrix', 'interface-matrix', 'communication-matrix', 'organisation', 'rfi-register', 'requirements', 'delivery-plan'];

/** The interpreter for a table header, or null. */
export function interpreterFor(header) {
  for (const id of ORDER) {
    const it = INTERPRETERS.find(x => x.id === id);
    const c = columns(header, it.spec);
    if (it.match(c)) return { ...it, columns: c };
  }
  return null;
}

/** Facts from one table block. */
export function interpretTable(block) {
  const it = interpreterFor(block.header);
  if (!it) return { interpreter: null, facts: [] };
  const facts = [];
  for (const r of block.rows) {
    for (const f of it.facts(it.columns, r)) {
      facts.push({ ...f, attrs: f.attrs ?? {}, status: it.status, location: `${block.location}, row ${r.row}`, excerpt: excerptOf(r.cells), method: `table:${it.id}` });
    }
  }
  return { interpreter: { id: it.id, label: it.label }, facts };
}
