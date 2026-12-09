/**
 * Phase 5.4 communication drafts (PIC-…): ONE draft model for record-based messages (the existing knowledge draft
 * builder: information requests, review reminders, coordination, model corrections, clarification, recovery,
 * escalation, …) and report-based messages (report distribution, management escalation, coordination review request,
 * meeting invitation, agenda). Nothing is sent from here.
 *
 *   recipients  proposed only from documented responsibilities (the record's provider / responsible / escalation
 *               route, the report's documented responsible parties, the persona mapping of the report's roles).
 *               A simulated or undocumented contact is never filled in as an address: the user types it.
 *   attachments the report's existing files (ids of this project's report files only)
 *   export      copy text, or an .eml file (X-Unsent: 1, opens as an editable draft) with the real attachments
 *   sending     only through the Gmail integration shared with Seagirt (/api/gmail/send), after the user's confirmation;
 *               this module provides that integration's `sendContext` / `recordSend` for PIC- ids
 */
import { createHash, randomBytes } from 'node:crypto';
import { ReportError } from './engine.mjs';
import { FORMATS } from './files.mjs';

export const RECORD_TYPES = { information: 'Information request', review_reminder: 'Review reminder', coordination: 'Coordination review request', correction: 'Model correction request', clarification: 'Technical clarification request',
  resubmission: 'Resubmission request', recovery: 'Recovery request', escalation: 'Escalation', submission: 'Submission reminder', acknowledgement: 'Acknowledgement request' };
export const REPORT_TYPES = { report_distribution: 'Report distribution', management_escalation: 'Management escalation', coordination_review: 'Coordination review request', meeting_invitation: 'Meeting invitation (draft)', agenda: 'Meeting agenda' };
const ID = /^PIC-\d{8}-[0-9a-f]{8}$/;
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const plain = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, n);
const PERSPECTIVE_ROLE = { 'project-manager': 'Project Manager', 'bim-manager': 'BIM Manager', 'information-manager': 'Information Manager', 'bim-coordinator': 'BIM Coordinator', 'document-controller': 'Document Controller', 'design-engineer': 'Design Engineer', 'bim-modeller': 'BIM Modeller' };

/** One short line about the proposed recipients (replaces the long notices). */
export function recipientLine(proposed) {
  if (!proposed.length) return 'No documented recipient: add the address yourself.';
  return `Proposed from project documents: ${proposed.slice(0, 3).map(p => `${p.role}${p.name ? `: ${p.name}` : ''}${p.simulated ? ' (simulated contact)' : p.name ? '' : ' (no person documented)'}`).join('; ')}${proposed.length > 3 ? ` +${proposed.length - 3}` : ''}. Check before sending.`;
}

export function createComms({ f, files, now = () => new Date().toISOString() }) {
  const newId = () => `PIC-${now().slice(0, 10).replace(/-/g, '')}-${randomBytes(4).toString('hex')}`;
  const store = project => f.store(project).commDrafts;

  /** Documented people for the report's roles (persona mapping) and its documented responsible parties. */
  function reportRecipients(ctx, report, type, toRole = null) {
    const out = [];
    const roles = toRole && PERSPECTIVE_ROLE[toRole] ? [toRole] : type === 'management_escalation' ? ['project-manager'] : [...new Set([ctx.role, ...(report.scope?.role ? [report.scope.role] : [])])];
    for (const role of roles) {
      try {
        const u = new URL(ctx.url.href); u.searchParams.set('role', role);
        const view = f.workspaceView(ctx.project, u, ctx.req);
        for (const p of view.persona?.people ?? []) {
          const c = p.contact ?? {};
          if (!c.people?.length) out.push({ role: p.role, name: null, email: null, simulated: false, basis: c.note ?? 'no document assigns a person to this role' });
          for (const person of c.people ?? []) out.push({ role: p.role, name: person.name, email: /@/.test(person.email ?? '') ? person.email : null, simulated: person.simulated, basis: person.sources?.[0] ?? 'project role mapping' });
        }
        if (!(view.persona?.people ?? []).length) out.push({ role: PERSPECTIVE_ROLE[role] ?? role, name: null, email: null, simulated: false, basis: 'no project role is mapped to this perspective' });
      } catch { /* no workspace for this role */ }
    }
    if (['management_escalation', 'coordination_review'].includes(type)) {
      for (const a of report.actionRegister ?? []) if (a.responsibleBasis && !/^Not established/.test(a.responsible)) out.push({ role: a.responsible, name: null, email: null, simulated: false, basis: `${a.responsibleBasis} (${a.record})` });
    }
    const seen = new Set();
    return out.filter(p => { const k = `${p.role}|${p.name ?? ''}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8);
  }

  function reportBody(report, type, attachments) {
    const sec = id => report.sections.find(s => s.id === id);
    const lines = [];
    const period = report.assessment?.horizon ? `assessment date ${report.assessment.date ?? 'current'}, horizon ${report.assessment.horizon}` : `assessment date ${report.assessment?.date ?? 'current'}`;
    const files = attachments.map(a => `- ${a.fileName}`).join('\n');
    if (type === 'report_distribution') {
      lines.push(`Please find attached the ${report.title} for ${report.project.name} (${period}).`, '', 'Summary:', report.executiveSummary.text);
    } else if (type === 'management_escalation') {
      const blocked = (sec('criticalActivities')?.table?.rows ?? []).filter(r => r._status === 'BLOCKED').slice(0, 8);
      lines.push(`Escalation from the ${report.title} (${period}).`, '', blocked.length ? 'Blocked activities needing a decision:' : 'Items needing a decision:',
        ...(blocked.length ? blocked.map(r => `- ${r.id} ${r.name} (planned start ${r.plannedStart ?? 'not recorded'})${r.mainBlocker ? `: ${clip(r.mainBlocker, 120)}` : ''}`) : (report.actionRegister ?? []).filter(a => /High/.test(a.priority ?? '')).slice(0, 8).map(a => `- ${a.record}: ${clip(a.problem, 140)}`)),
        '', 'Requested: a decision or a committed recovery date for each item. No delay or cost impact is calculated by the system.');
    } else if (type === 'coordination_review') {
      const rows = (sec('coordinationReviews')?.table?.rows ?? sec('coordinationFindings')?.table?.rows ?? []).slice(0, 12);
      lines.push(`Coordination review request from the ${report.title} (${period}).`, '', 'Please review these computed intersections and record whether each is an actionable clash, an intentional connection or a penetration:',
        ...rows.map(r => `- ${r.id}${r.title ? ` ${clip(r.title, 100)}` : ''}${r.affects ? ` (affects ${r.affects})` : ''}`), '', 'They are computed intersections, not confirmed clashes, until reviewed.');
    } else if (type === 'meeting_invitation' || type === 'agenda') {
      const items = (sec('meetingAgenda')?.table?.rows ?? []).slice(0, 15);
      lines.push(type === 'meeting_invitation' ? `Proposed meeting: ${report.title.replace(/ Agenda$/, '')} for ${report.project.name}.` : `Agenda for the coordination meeting, ${report.project.name} (${period}).`,
        ...(type === 'meeting_invitation' ? ['Date, time and attendees: to be agreed (the system does not propose them).'] : []), '', 'Proposed agenda:',
        ...(items.length ? items.map((r, i) => `${i + 1}. ${clip(r.topic ?? r.item ?? r.title ?? r.id, 140)}${r.decision ? ` (decision needed: ${clip(r.decision, 80)})` : ''}`) : ['1. Review of open findings and outstanding information (no agenda items were collected)']));
    }
    lines.push('', `Report: ${report.id} revision ${report.revision}, generated ${report.generatedAt.slice(0, 16).replace('T', ' ')} UTC (${report.provenance.operatingMode}).`);
    if (report.project.demoData) lines.push('Note: the report is based on a demonstration dataset (simulated workflow and/or synthetic records), not real project events.');
    if (files) lines.push('', 'Attachments:', files);
    return lines.join('\n');
  }

  function attachmentsOf(project, report, ids) {
    const all = f.store(project).reports.files(report.id, report.revision).filter(x => x.format !== 'png');
    return ids ? all.filter(x => ids.includes(x.fileId)) : all;
  }

  /** A new draft. body: { type, reportId?, revision?, recordId?, activityId?, attach?: true | [fileIds] } */
  async function create(ctx, body, reportEngine) {
    const type = String(body?.type ?? '');
    const at = now();
    if (REPORT_TYPES[type]) {
      const report = reportEngine.get(ctx, String(body.reportId ?? ''), body.revision ? Number(body.revision) : null);
      // the attachments are this revision's files: exported now (template formats) when the revision has none yet
      if (body.attach !== false && !attachmentsOf(ctx.project, report, null).length) await files.exportReport(ctx.project, report, report.scope.formats);
      const atts = body.attach === false ? [] : attachmentsOf(ctx.project, report, Array.isArray(body.attach) ? body.attach : null);
      const proposed = reportRecipients(ctx, report, type, body.toRole ? String(body.toRole) : null);
      const d = { id: newId(), kind: 'report', type, typeLabel: REPORT_TYPES[type], projectId: ctx.project.id, reportId: report.id, revision: report.revision, recordId: null, activityId: null,
        subject: plain(`${REPORT_TYPES[type].replace(' (draft)', '')}: ${report.title} (${report.project.name}${report.assessment?.date ? `, ${report.assessment.date}` : ''})`, 300), body: reportBody(report, type, atts),
        to: prefill(proposed, ctx.rights), cc: '', bcc: '', proposed, recipientNote: recipientLine(proposed), attachments: atts.map(a => a.fileId), sendState: 'DRAFT', sends: [],
        illustrative: Boolean(report.project.demoData) || proposed.some(p => p.simulated), createdAt: at, updatedAt: at, createdBy: ctx.actor ?? null, rights: Boolean(report.rights), userEdited: false, sources: [`${report.id} r${report.revision}`] };
      store(ctx.project).save(d);
      return d;
    }
    if (RECORD_TYPES[type]) {
      const recordId = String(body.recordId ?? '');
      if (!/^[A-Za-z0-9._:-]{1,80}$/.test(recordId)) throw new ReportError('INVALID_RECORD', 'A record id is required for this draft type.');
      const kd = f.knowledge.draft(ctx.project, f.store(ctx.project), recordId, body.activityId ? String(body.activityId) : null, { showContacts: ctx.rights, type });
      const proposed = (kd.resolution ? [...(type === 'escalation' ? kd.resolution.escalation ?? [] : ['review_reminder', 'acknowledgement'].includes(type) ? kd.resolution.responsible : kd.resolution.providers.length ? kd.resolution.providers : kd.resolution.responsible)] : [])
        .flatMap(r => (r.contact?.people?.length ? r.contact.people.map(p => ({ role: r.role, name: p.name, email: /@/.test(p.email ?? '') ? p.email : null, simulated: Boolean(p.simulated), basis: p.sources?.[0] ?? 'documented responsibility' })) : [{ role: r.role, name: null, email: null, simulated: false, basis: r.contact?.note ?? 'no document assigns a person to this role' }])).slice(0, 6);
      let atts = [];
      if (body.reportId) { const report = reportEngine.get(ctx, String(body.reportId)); atts = attachmentsOf(ctx.project, report, Array.isArray(body.attach) ? body.attach : null); }
      const d = { id: newId(), kind: 'record', type, typeLabel: RECORD_TYPES[type], projectId: ctx.project.id, reportId: body.reportId ? String(body.reportId) : null, revision: null, recordId, activityId: body.activityId ? String(body.activityId) : null,
        subject: plain(kd.subject, 300), body: `${kd.message}${atts.length ? `\n\nAttachments:\n${atts.map(a => `- ${a.fileName}`).join('\n')}` : ''}`, to: prefill(proposed, ctx.rights), cc: '', bcc: '', proposed, recipientNote: recipientLine(proposed),
        ccRoles: kd.cc ?? [], attachments: atts.map(a => a.fileId), sendState: 'DRAFT', sends: [], illustrative: Boolean(kd.simulatedContacts), createdAt: at, updatedAt: at, createdBy: ctx.actor ?? null, rights: false, userEdited: false,
        sources: (kd.sources ?? []).map(s => `${s.document} · ${s.location}`) };
      store(ctx.project).save(d);
      return d;
    }
    throw new ReportError('INVALID_TYPE', `Draft type must be one of ${[...Object.keys(RECORD_TYPES), ...Object.keys(REPORT_TYPES)].join(', ')}.`);
  }
  /** Only a documented, real (not simulated) address visible to this session is filled in. */
  const prefill = (proposed, rights) => (rights ? proposed.filter(p => p.email && !p.simulated).map(p => p.email).join(', ') : '');

  function get(ctx, id) {
    if (!ID.test(String(id))) throw new ReportError('NOT_FOUND', 'No such draft.', 404);
    const d = store(ctx.project).get(id);
    if (!d || d.projectId !== ctx.project.id) throw new ReportError('NOT_FOUND', 'No such draft in this project.', 404);
    if (d.rights && !ctx.rights) throw new ReportError('FORBIDDEN', 'This draft belongs to a report generated with configuration rights.', 403);
    return d;
  }
  /** Edit the text, recipients and attachments (only this draft's report files). A sent draft is not edited: copy it. */
  function update(ctx, id, body) {
    const d = get(ctx, id);
    if (['SENT', 'SENDING', 'SEND_STATUS_UNKNOWN'].includes(d.sendState)) throw new ReportError('ALREADY_SENT', 'This draft was sent (or its send status is unknown). Copy it to make changes.', 409);
    const next = { ...d };
    for (const k of ['to', 'cc', 'bcc']) if (body[k] !== undefined) next[k] = plain(Array.isArray(body[k]) ? body[k].join(', ') : body[k], 2000);
    if (body.subject !== undefined) next.subject = plain(body.subject, 300).replace(/[\r\n]+/g, ' ');
    if (body.body !== undefined) next.body = plain(body.body, 20000);
    if (Array.isArray(body.attachments)) {
      if (!d.reportId && body.attachments.length) throw new ReportError('INVALID_ATTACHMENT', 'This draft has no report to attach.');
      const allowedIds = d.reportId ? new Set(f.store(ctx.project).reports.files(d.reportId).filter(x => x.format !== 'png').map(x => x.fileId)) : new Set();
      const bad = body.attachments.filter(x => !allowedIds.has(x));
      if (bad.length) throw new ReportError('INVALID_ATTACHMENT', 'Attachments must be files of this draft\'s report.');
      next.attachments = [...new Set(body.attachments)];
    }
    next.userEdited = true; next.updatedAt = now();
    if (d.sendState === 'FAILED') next.sendState = 'DRAFT';
    store(ctx.project).save(next);
    return next;
  }
  function copy(ctx, id) {
    const d = get(ctx, id);
    const at = now();
    const n = { ...d, id: newId(), sendState: 'DRAFT', sends: [], createdAt: at, updatedAt: at, copiedFrom: d.id };
    store(ctx.project).save(n);
    return n;
  }
  const list = (ctx, reportId = null) => store(ctx.project).list().filter(d => (ctx.rights || !d.rights) && (!reportId || d.reportId === reportId));

  function attachmentFiles(project, d) {
    const out = [], missing = [];
    for (const fid of d.attachments ?? []) {
      const meta = f.store(project).reports.file(fid);
      const bytes = meta ? files.readMeta(project, meta) : null;
      if (!meta || !bytes) { missing.push(meta?.fileName ?? fid); continue; }
      out.push({ artifactId: meta.fileId, filename: meta.fileName, mime: FORMATS[meta.format].mime, bytes });
    }
    return { files: out, missing };
  }

  /** An editable .eml (no From; X-Unsent so mail programs open it as a draft) with the real attachments. */
  async function eml(ctx, id) {
    const d = get(ctx, id);
    const { files: atts, missing } = attachmentFiles(ctx.project, d);
    if (missing.length) throw new ReportError('ATTACHMENT_MISSING', `Attachment not available: ${missing.join(', ')}. Export the report again.`, 409);
    const { default: MailComposer } = await import('nodemailer/lib/mail-composer/index.js');
    const addr = v => String(v ?? '').split(/[,;\s]+/).map(x => x.trim()).filter(x => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x));
    const mail = new MailComposer({ to: addr(d.to), cc: addr(d.cc).length ? addr(d.cc) : undefined, subject: d.subject, text: d.body, headers: { 'X-Unsent': '1', 'X-PI-Draft': d.id },
      attachments: atts.map(a => ({ filename: a.filename, content: a.bytes, contentType: a.mime })) });
    const buf = await new Promise((resolve, reject) => mail.compile().build((e, m) => (e ? reject(e) : resolve(m))));
    return { bytes: buf, fileName: `${d.id}.eml` };
  }

  /**
   * The Gmail integration's view of a PI draft (same contract as Seagirt's reportAccess): the project comes from the
   * request (x-pi-project), the draft must belong to it, its attachments are this project's report files.
   */
  function gmailAccess({ ctxOf }) {
    const ownerOf = (req, project) => { const m = /(?:^|;\s*)pi_ask=([0-9a-f-]{36})/.exec(String(req.headers?.cookie ?? '')); const s = m?.[1] ?? String(req.headers?.['x-pi-ask-session'] ?? ''); return `pi:${project.id}:${s ? createHash('sha256').update(s).digest('hex').slice(0, 16) : 'local'}`; };
    return {
      async sendContext(req, fileName, id) {
        const ctx = ctxOf(req);
        const d = get(ctx, id);
        const { files: atts, missing } = attachmentFiles(ctx.project, d);
        return { owner: ownerOf(req, ctx.project), projectId: ctx.project.id, reportId: d.id, revision: d.revision ?? 0, fileName: fileName || d.id,
          draft: { to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, body: d.body, bodyHtml: null, attachmentIds: d.attachments, sendState: d.sendState, draftId: d.id }, files: atts, missing, illustrative: Boolean(d.illustrative) };
      },
      async recordSend(req, fileName, id, { state, attemptId, sent = null, failure = null }) {
        const ctx = ctxOf(req);
        const d = get(ctx, id);
        const sends = [...(d.sends ?? []).filter(x => x.attemptId !== attemptId), { attemptId, state, at: now(), messageId: sent?.messageId ?? null, to: sent?.to ?? null, failure }];
        store(ctx.project).save({ ...d, sendState: state, sends, updatedAt: now() });
      },
    };
  }
  return { create, get, update, copy, list, eml, gmailAccess, types: () => ({ record: RECORD_TYPES, report: REPORT_TYPES }) };
}
