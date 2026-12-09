/**
 * Phase 5.4 Ask the Twin report and communication tools. They call the SAME report engine, snapshots and drafts as the
 * screens (f.reports). They create report revisions, report files and communication drafts: generated artifacts of this
 * project, never a change to project data, ACC or IFC. No tool sends anything: "send it" ends with a draft that the user
 * sends from the draft editor (Gmail, after confirming).
 *
 * The conversation remembers the active report (conversation.activeReport) so "include only electrical", "make the
 * summary shorter", "export it as PDF", "draft an email with this report" refer to it.
 */
const TEMPLATE_IDS = ['weekly-readiness', 'critical-blockers', 'management-summary', 'bim-quality', 'model-acceptance', 'requirement-compliance', 'information-delivery', 'information-exchange', 'information-governance', 'bim-coordination', 'coordination-agenda', 'finding-detail', 'document-review', 'overdue-documents', 'document-versions', 'engineering-gaps', 'equipment-completeness', 'schedule-vs-model', 'technical-clarification', 'modelling-tasks', 'model-corrections', 'element-validation', 'readiness-comparison'];
const DRAFT_TYPES = ['report_distribution', 'management_escalation', 'coordination_review', 'meeting_invitation', 'agenda', 'information', 'review_reminder', 'coordination', 'correction', 'clarification', 'resubmission', 'recovery', 'escalation', 'submission', 'acknowledgement'];
const FILE_URL = (fid, project) => `/api/project-intelligence/intel/reports/files/${fid}?project=${encodeURIComponent(project)}`;
const REPORT_ID = '^PIR-[\\w-]{6,40}$';

export function createReportTools(f, { str, ToolError }) {
  const R = () => { if (!f.reports) throw new ToolError('UNAVAILABLE', 'Reporting is not available on this server.'); return f.reports; };
  const rctx = ctx => ({ ...ctx, actor: ctx.actor ?? null });
  const active = (ctx, id) => {
    const rid = id ?? ctx.conversation?.activeReport?.id;
    if (!rid) throw new ToolError('NOT_FOUND', 'There is no report in this conversation yet: generate one first (for example "prepare my weekly readiness report").');
    return rid;
  };
  const remember = (ctx, rep) => { if (ctx.conversation) ctx.conversation.activeReport = { id: rep.id, revision: rep.revision, title: rep.title }; };
  const wrapErr = e => { if (e?.code && e?.message && !(e instanceof ToolError)) throw new ToolError(e.code, e.message); throw e; };

  function card(ctx, rep, files = []) {
    const visible = (rep.files ?? files).filter(x => x.format !== 'png' && x.revision === rep.revision);
    const allFiles = [...new Map([...visible, ...files].map(x => [x.fileId, x])).values()].filter(x => x.format !== 'png');
    return {
      type: 'report_card', title: rep.title, reportId: rep.id, revision: rep.revision, template: rep.template, project: rep.project.name, period: rep.assessment?.horizon ?? null, assessmentDate: rep.assessment?.date ?? null,
      generatedAt: rep.generatedAt, mode: rep.mode, summaryMode: rep.executiveSummary.mode, summary: str(rep.executiveSummary.text, 3900), summaryNote: rep.executiveSummary.note, demoData: rep.project.demoData,
      sections: rep.sections.map(s => ({ id: s.id, title: s.title, rows: s.table?.rows?.length ?? null, empty: Boolean(s.empty) })).slice(0, 40),
      files: allFiles.slice(0, 10).map(x => ({ fileId: x.fileId, format: x.format, fileName: x.fileName, bytes: x.bytes, url: FILE_URL(x.fileId, ctx.project.id) })),
      comparison: rep.comparison ? (rep.comparison.available ? { available: true, previous: rep.comparison.previous?.capturedAt ?? null } : { available: false, message: rep.comparison.message }) : null,
      reason: rep.provenance?.reason ?? null, primary: true,
    };
  }
  const result = rep => ({ reportId: rep.id, revision: rep.revision, title: rep.title, template: rep.template, mode: rep.mode, assessment: rep.assessment, executiveSummary: { text: str(rep.executiveSummary.text, 1600), mode: rep.executiveSummary.mode },
    sections: rep.sections.map(s => ({ id: s.id, title: s.title, metrics: (s.metrics ?? []).slice(0, 6), rows: s.table?.rows?.length ?? null, empty: s.empty ?? null })), actionRegister: (rep.actionRegister ?? []).length, evidence: (rep.evidence ?? []).length,
    limitations: (rep.limitations ?? []).slice(0, 8), comparison: rep.comparison ? { available: rep.comparison.available, message: rep.comparison.message ?? null, transitions: rep.comparison.available ? Object.fromEntries(Object.entries(rep.comparison.transitions).map(([k, v]) => [k, Array.isArray(v) ? v.length : v])) : null } : null,
    revisionReason: rep.provenance?.reason ?? null });
  const evidenceOf = rep => [{ source: `report ${rep.id} revision ${rep.revision}`, type: 'generated report (deterministic data from the existing engines)' }, ...(rep.evidence ?? []).slice(0, 6).map(e => ({ source: e.source, type: e.type ?? 'evidence', location: e.location ?? undefined }))];

  const scopeProps = {
    period: { type: 'string', enum: ['7d', '2w', '4w', '6w'] }, assessment_date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    disciplines: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 8 }, storey: { type: 'string', maxLength: 60 }, record_ids: { type: 'array', items: { type: 'string', maxLength: 80 }, maxItems: 50 },
    audience: { type: 'string', enum: ['project team', 'management', 'design team', 'contractor'] }, summary_length: { type: 'string', enum: ['short', 'standard'] },
  };
  const toReq = a => ({ ...(a.period ? { period: a.period } : {}), ...(a.assessment_date ? { assessmentDate: a.assessment_date } : {}), ...(a.disciplines ? { disciplines: a.disciplines } : {}), ...(a.storey ? { storey: a.storey } : {}),
    ...(a.record_ids ? { recordIds: a.record_ids } : {}), ...(a.audience ? { audience: a.audience } : {}), ...(a.summary_length ? { summaryLength: a.summary_length } : {}) });

  return [
    {
      name: 'generate_report',
      description: 'Generate a project report from a template (deterministic data from the existing engines; a readiness template also captures the current assessment and compares it with the previous comparable one). Templates: weekly-readiness, critical-blockers, management-summary (PM); bim-quality, model-acceptance, requirement-compliance (BIM manager); information-delivery, information-exchange, information-governance (information manager); bim-coordination, coordination-agenda, finding-detail (BIM coordinator); document-review, overdue-documents, document-versions (document controller); engineering-gaps, equipment-completeness, schedule-vs-model, technical-clarification (design engineer); modelling-tasks, model-corrections, element-validation (BIM modeller); readiness-comparison. Without a template the words or the role decide. Use for "prepare my weekly report", "create a BIM quality report", "generate the coordination agenda". It creates a report artifact; it changes no project data.',
      input_schema: { type: 'object', additionalProperties: false, properties: { template: { type: 'string', enum: TEMPLATE_IDS }, words: { type: 'string', maxLength: 300 }, ...scopeProps, formats: { type: 'array', items: { type: 'string', enum: ['pdf', 'xlsx', 'docx'] }, maxItems: 3 } } },
      output: '{ reportId, revision, title, executiveSummary, sections, comparison }', permission: 'generate (report artifact)', scope: 'project', limits: { rows: 2000 },
      async handler(ctx, a) {
        try {
          const rep = await R().engine.generate(rctx(ctx), { template: a.template, words: a.words ?? ctx.question ?? '', ...toReq(a) });
          const files = a.formats?.length ? await R().files.exportReport(ctx.project, rep, a.formats) : [];
          remember(ctx, rep);
          return { result: { ...result(rep), files: files.map(x => ({ format: x.format, fileName: x.fileName, bytes: x.bytes })) }, evidence: evidenceOf(rep), entities: [], actions: [], components: [card(ctx, rep, files)] };
        } catch (e) { return wrapErr(e); }
      },
    },
    {
      name: 'revise_report',
      description: 'Revise the active report of this conversation (or report_id): a NEW immutable revision. Filters (disciplines, storey, period, assessment_date, record_ids) re-collect the data; add_sections / remove_sections change the content; summary_length "short", audience, title; narrative replaces the executive summary text with the user\'s own words (labelled user-edited; figures never change). Use for "include only electrical and mechanical", "add coordination reviews", "make the summary shorter", "remove the evidence appendix", "make it suitable for management".',
      input_schema: { type: 'object', additionalProperties: false, properties: { report_id: { type: 'string', pattern: REPORT_ID }, ...scopeProps, add_sections: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 10 }, remove_sections: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 10 },
        title: { type: 'string', maxLength: 160 }, narrative: { type: 'string', maxLength: 6000 }, include_evidence: { type: 'boolean' } } },
      output: '{ reportId, revision, revisionReason, … }', permission: 'generate (report revision)', scope: 'project (this conversation)', limits: {},
      async handler(ctx, a) {
        try {
          const change = { ...toReq(a), ...(a.add_sections ? { addSections: a.add_sections } : {}), ...(a.remove_sections ? { removeSections: a.remove_sections } : {}), ...(a.title ? { title: a.title } : {}), ...(a.narrative ? { narrative: { executiveSummary: a.narrative } } : {}), ...(a.include_evidence !== undefined ? { includeEvidence: a.include_evidence } : {}) };
          if (!Object.keys(change).length) throw new ToolError('INVALID_INPUT', 'Say what to change (filters, sections, summary length, audience, title or narrative).');
          const next = await R().engine.revise(rctx(ctx), active(ctx, a.report_id), change);
          const rep = R().engine.get(rctx(ctx), next.id, next.revision);
          remember(ctx, rep);
          return { result: result(rep), evidence: evidenceOf(rep), entities: [], actions: [], components: [card(ctx, rep)] };
        } catch (e) { return wrapErr(e); }
      },
    },
    {
      name: 'export_report',
      description: 'Export the active report (or report_id, latest revision) as PDF, Excel (xlsx) and/or Word (docx). Returns secure download links. Use for "export it as PDF and Excel", "give me the Word version".',
      input_schema: { type: 'object', additionalProperties: false, required: ['formats'], properties: { report_id: { type: 'string', pattern: REPORT_ID }, formats: { type: 'array', items: { type: 'string', enum: ['pdf', 'xlsx', 'docx'] }, minItems: 1, maxItems: 3 } } },
      output: '{ reportId, revision, files[] }', permission: 'generate (report files)', scope: 'project', limits: {},
      async handler(ctx, a) {
        try {
          const rep = R().engine.get(rctx(ctx), active(ctx, a.report_id));
          const files = await R().files.exportReport(ctx.project, rep, a.formats);
          remember(ctx, rep);
          return { result: { reportId: rep.id, revision: rep.revision, files: files.map(x => ({ format: x.format, fileName: x.fileName, bytes: x.bytes })) }, evidence: evidenceOf(rep).slice(0, 1), entities: [],
            actions: files.map(x => ({ type: 'download', label: `Download ${x.format.toUpperCase()}`, url: FILE_URL(x.fileId, ctx.project.id), fileName: x.fileName })), components: [card(ctx, R().engine.get(rctx(ctx), rep.id, rep.revision), files)] };
        } catch (e) { return wrapErr(e); }
      },
    },
    {
      name: 'draft_communication',
      description: `Create a communication DRAFT (never sent): report-based ${DRAFT_TYPES.slice(0, 5).join(', ')} (the active report or report_id; its files are attached), or record-based ${DRAFT_TYPES.slice(5).join(', ')} (record_id, optional activity_id; optionally attach the active report). Recipients are proposed only from documented responsibilities; simulated or undocumented contacts are never filled in as addresses. Use for "draft an email to the coordinator with this report", "prepare an information request for DEL-025", "send it" (the user sends from the draft editor through Gmail after confirming; the assistant never sends).`,
      input_schema: { type: 'object', additionalProperties: false, required: ['type'], properties: { type: { type: 'string', enum: DRAFT_TYPES }, report_id: { type: 'string', pattern: REPORT_ID }, record_id: { type: 'string', maxLength: 80 }, activity_id: { type: 'string', maxLength: 80 }, attach_report: { type: 'boolean' }, to_role: { type: 'string', enum: ['project-manager', 'bim-manager', 'information-manager', 'bim-coordinator', 'document-controller', 'design-engineer', 'bim-modeller'], description: 'whom a report-based draft is for (a perspective); its documented people are proposed' } } },
      output: '{ draftId, subject, recipientNote, attachments }', permission: 'generate (communication draft; nothing is sent)', scope: 'project', limits: {},
      async handler(ctx, a) {
        try {
          const reportBased = DRAFT_TYPES.slice(0, 5).includes(a.type);
          const reportId = reportBased ? active(ctx, a.report_id) : a.attach_report ? active(ctx, a.report_id) : a.report_id ?? null;
          if (!reportBased && !a.record_id) throw new ToolError('INVALID_INPUT', `A ${a.type} draft needs the record it is about (record_id).`);
          const d = await R().comms.create(rctx(ctx), { type: a.type, reportId, recordId: a.record_id, activityId: a.activity_id, toRole: a.to_role }, R().engine);
          const atts = d.attachments.map(fid => f.store(ctx.project).reports.file(fid)).filter(Boolean);
          return { result: { draftId: d.id, type: d.typeLabel, subject: d.subject, to: d.to || null, recipientNote: d.recipientNote, attachments: atts.map(x => x.fileName), sent: false, illustrative: d.illustrative,
            note: 'Draft only. The user reviews it in the draft editor and sends it from their Gmail after confirming, or copies it / downloads it as .eml.' }, evidence: d.sources.slice(0, 4).map(s => ({ source: s, type: 'draft source' })), entities: [],
            actions: [{ type: 'open_draft', label: 'Open the draft', draftId: d.id }], components: [{ type: 'comm_draft', title: d.typeLabel, draftId: d.id, subject: d.subject, recipientNote: d.recipientNote, to: d.to || null, attachments: atts.map(x => ({ fileName: x.fileName, format: x.format })), illustrative: d.illustrative, primary: true }] };
        } catch (e) { return wrapErr(e); }
      },
    },
    {
      name: 'readiness_history',
      description: 'Readiness snapshots: capture (store the current assessment; an identical one is not stored twice), compare (the latest snapshot with the previous comparable one: newly blocked, newly at risk, became ready, entered / left the horizon, and why two assessments differ), list. Snapshots exist only from real capture times; there is no earlier history unless one was captured. Use for "what changed since last week", "capture the current readiness".',
      input_schema: { type: 'object', additionalProperties: false, required: ['view'], properties: { view: { type: 'string', enum: ['capture', 'compare', 'list'] }, disciplines: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 8 } } },
      output: '{ snapshots | comparison | captured }', permission: 'generate (snapshot)', scope: 'project', limits: { list: 50 },
      handler(ctx, a) {
        const S = R().snapshots;
        if (a.view === 'capture') { const out = S.capture(rctx(ctx), { trigger: 'manual', scope: { disciplines: a.disciplines ?? [] }, by: ctx.actor ?? null }); return { result: { id: out.snapshot.id, capturedAt: out.snapshot.capturedAt, assessmentDate: out.snapshot.assessmentDate, summary: out.snapshot.summary, duplicate: out.duplicate, note: out.duplicate ? 'Identical to an existing snapshot: nothing new stored.' : 'Captured.' }, evidence: [{ source: `readiness engine, rule set ${out.snapshot.rules.id} v${out.snapshot.rules.version}`, type: 'readiness snapshot' }], entities: [], actions: [], components: [] }; }
        const all = S.list(rctx(ctx)).filter(s => JSON.stringify(s.scope ?? {}) === JSON.stringify({ disciplines: a.disciplines ?? [] }));
        if (a.view === 'list') return { result: { total: all.length, snapshots: all.slice(-50).map(s => ({ id: s.id, capturedAt: s.capturedAt, assessmentDate: s.assessmentDate, trigger: s.trigger, summary: s.summary })) }, evidence: [], entities: [], actions: [], components: [] };
        const cur = all.at(-1);
        if (!cur) return { result: { available: false, message: 'No comparable previous assessment is available.', note: 'No snapshot has been captured for this scope yet.' }, evidence: [], entities: [], actions: [], components: [] };
        const { previous, incompatible } = S.previousOf(rctx(ctx), cur);
        const cmp = S.compare(previous, cur);
        const t = cmp.transitions;
        return { result: cmp.available ? { available: true, previous: cmp.previous, current: cmp.current, differences: cmp.differences, newlyBlocked: t.newlyBlocked, newlyAtRisk: t.newlyAtRisk, becameReady: t.becameReady, otherChanges: t.otherChanges, unchanged: t.unchanged, enteredHorizon: t.enteredHorizon.length, leftHorizon: t.leftHorizon.length, deliveryChanges: cmp.deliveryChanges.length, modelChanges: cmp.modelChanges, incompatibleEarlier: incompatible }
          : { available: false, message: cmp.message, incompatibleEarlier: incompatible }, evidence: [{ source: 'readiness snapshots', type: 'captured assessments' }], entities: [], actions: [],
          components: cmp.available ? [{ type: 'metric_group', title: 'Since the previous assessment', metrics: [{ label: 'Newly blocked', value: t.newlyBlocked.length }, { label: 'Newly at risk', value: t.newlyAtRisk.length }, { label: 'Became ready', value: t.becameReady.length }, { label: 'Unchanged', value: t.unchanged }] }] : [] };
      },
    },
    {
      name: 'list_reports',
      description: 'The project\'s generated reports (latest revision of each, newest first) with their formats. Use for "show my reports", "open the last BIM quality report".',
      input_schema: { type: 'object', additionalProperties: false, properties: { template: { type: 'string', enum: TEMPLATE_IDS }, limit: { type: 'integer', minimum: 1, maximum: 50 } } },
      output: '{ total, reports[] }', permission: 'read', scope: 'project', limits: { rows: 50 },
      handler(ctx, a) {
        const list = R().engine.list(rctx(ctx)).filter(r => !a.template || r.template === a.template).slice(0, a.limit ?? 20);
        return { result: { total: list.length, reports: list }, evidence: [{ source: 'report library', type: 'generated reports' }], entities: [], actions: list.slice(0, 3).map(r => ({ type: 'open_report', label: `Open ${r.title} (r${r.revision})`, reportId: r.id, revision: r.revision })),
          components: list.length ? [{ type: 'table', title: 'Generated reports', columns: [{ key: 'title', label: 'Report' }, { key: 'revision', label: 'Rev' }, { key: 'generatedAt', label: 'Generated' }, { key: 'formats', label: 'Files' }], rows: list.map(r => ({ title: r.title, revision: r.revision, generatedAt: String(r.generatedAt).slice(0, 16).replace('T', ' '), formats: r.formats.join(', ') || '—', _report: { id: r.id } })), total: list.length }] : [] };
      },
    },
  ];
}
