/**
 * Phase 5.4 report and communication routes (Project Intelligence). Every route is scoped to the request's project
 * (x-pi-project) and evaluated with the server's rights (configuration rights from canConfigure, never the role).
 *
 *   GET  /intel/reports/templates[?role=]           templates (all, the role's first)
 *   GET  /intel/reports                             report history (latest revision of each report)
 *   POST /intel/reports                             { template | words, period, assessmentDate, disciplines, storey, recordIds, sections, audience, summaryLength, formats?, context } → report
 *   GET  /intel/reports/PIR-…[?revision=]           one report revision (with its revisions and files)
 *   POST /intel/reports/PIR-…/revise                { change } → new immutable revision
 *   POST /intel/reports/PIR-…/export                { formats, revision? } → files
 *   POST /intel/reports/PIR-…/model-snapshot        { image (PNG data URL), caption, model, version, elements, record, status, legend } → new revision
 *   GET  /intel/reports/files/F-…                   secure download (this project's file of a report the session may see)
 *   GET  /intel/reports/snapshots                   readiness snapshots (metadata)
 *   POST /intel/reports/snapshots                   capture the current assessment (deduplicated) { context, disciplines? }
 *   GET  /intel/reports/snapshots/compare[?from=&to=]  compare two snapshots (default: the latest with the previous comparable one)
 *   GET  /intel/comms/types · GET /intel/comms[?report=] · POST /intel/comms · GET|PUT /intel/comms/PIC-… · POST /intel/comms/PIC-…/copy · GET /intel/comms/PIC-…/eml
 */
import { ApsError } from '../../../../shared/server/aps/oauth.mjs';
import { createReportEngine, ReportError } from './engine.mjs';
import { createSnapshots, NO_HISTORY } from './snapshots.mjs';
import { createReportFiles } from './files.mjs';
import { createComms } from './comms.mjs';
import { TEMPLATES } from './templates.mjs';

export function createReportRoutes({ facade, getTools, toolContext, canConfigure, actor = () => null, dataDir, env = process.env, aiProvider = () => null, logger = console, now }) {
  const snapshots = createSnapshots({ f: facade, ...(now ? { now } : {}) });
  const aiOn = () => String(env.PI_REPORT_AI ?? '').trim() === 'on';
  const engine = createReportEngine({ f: facade, snapshots, getTools, provider: () => (aiOn() ? aiProvider() : null), logger, ...(now ? { now } : {}) });
  const files = createReportFiles({ f: facade, dataDir, logger });
  const comms = createComms({ f: facade, files, ...(now ? { now } : {}) });

  const ctxOf = (project, req, rawCtx) => {
    const c = toolContext(project, req, rawCtx ?? {});
    return { ...c, actor: actor(req) ?? null };
  };
  const queryCtx = (url) => ({ role: url.searchParams.get('role') ?? undefined, discipline: url.searchParams.get('discipline') ?? undefined });
  const wrap = e => (e instanceof ReportError ? new ApsError(e.code, e.status, e.message) : e);
  const summaryOf = r => ({ id: r.id, revision: r.revision, title: r.title, template: r.template, generatedAt: r.generatedAt, mode: r.mode, assessment: r.assessment, executiveSummary: r.executiveSummary, files: r.files ?? [], revisions: r.revisions ?? null });

  async function handle(req, res, path, url, method, project, sendJson, readBody) {
    if (!path.startsWith('/intel/reports') && !path.startsWith('/intel/comms')) return false;
    try {
      let m;
      if (method === 'GET' && path === '/intel/reports/templates') {
        const role = url.searchParams.get('role');
        const list = TEMPLATES.map(t => ({ id: t.id, title: t.title, roles: t.roles, sections: t.sections, optional: t.optional, formats: t.formats, filters: t.filters, audience: t.audience, sources: t.sources, primary: role ? t.roles[0] === role : false, forRole: role ? t.roles.includes(role) : true }));
        sendJson(res, 200, { templates: role ? [...list.filter(t => t.primary), ...list.filter(t => !t.primary && t.forRole), ...list.filter(t => !t.forRole)] : list, aiNarrative: aiOn() ? 'on (PI_REPORT_AI=on; numbers checked against the facts)' : 'off (deterministic summaries)' });
        return true;
      }
      if (!project) throw new ApsError('NO_PROJECT', 409, 'Choose a project first.');
      const rights = canConfigure(req).ok;
      if (method === 'GET' && path === '/intel/reports') { sendJson(res, 200, { reports: engine.list(ctxOf(project, req, queryCtx(url))) }); return true; }
      if (method === 'POST' && path === '/intel/reports') {
        const body = await readBody(req, 64_000);
        const ctx = ctxOf(project, req, body?.context);
        const t0 = Date.now();
        const report = await engine.generate(ctx, body ?? {});
        const exported = Array.isArray(body?.formats) && body.export === true ? await files.exportReport(project, report, body.formats) : [];
        sendJson(res, 201, { report: { ...report, files: exported, revisions: [{ revision: 1 }] }, ms: Date.now() - t0 });
        return true;
      }
      if (method === 'GET' && path === '/intel/reports/snapshots') {
        const ctx = ctxOf(project, req, queryCtx(url));
        sendJson(res, 200, { snapshots: snapshots.list(ctx).map(s => ({ id: s.id, capturedAt: s.capturedAt, assessmentDate: s.assessmentDate, trigger: s.trigger, scope: s.scope, rules: s.rules, summary: s.summary, records: s.sources.records, restricted: Boolean(s.restrictedHidden) })), retention: 200 });
        return true;
      }
      if (method === 'POST' && path === '/intel/reports/snapshots') {
        const body = await readBody(req, 16_000);
        const ctx = ctxOf(project, req, body?.context);
        const out = snapshots.capture(ctx, { trigger: 'manual', scope: { disciplines: Array.isArray(body?.disciplines) ? body.disciplines.map(String).slice(0, 8) : [] }, by: ctx.actor });
        sendJson(res, out.duplicate ? 200 : 201, { snapshot: { id: out.snapshot.id, capturedAt: out.snapshot.capturedAt, assessmentDate: out.snapshot.assessmentDate, summary: out.snapshot.summary }, duplicate: out.duplicate,
          note: out.duplicate ? 'The current assessment is identical to an existing snapshot (same data, rules, date and scope): nothing new was stored.' : 'Snapshot captured.' });
        return true;
      }
      if (method === 'GET' && path === '/intel/reports/snapshots/compare') {
        const ctx = ctxOf(project, req, queryCtx(url));
        const all = snapshots.list(ctx);
        const byId = id => { const s = all.find(x => x.id === id); if (!s) throw new ApsError('NOT_FOUND', 404, `No snapshot ${id} in this project.`); return s; };
        const to = url.searchParams.get('to') ? byId(url.searchParams.get('to')) : all.at(-1) ?? null;
        if (!to) { sendJson(res, 200, { available: false, message: NO_HISTORY }); return true; }
        const from = url.searchParams.get('from') ? byId(url.searchParams.get('from')) : snapshots.previousOf(ctx, to).previous;
        sendJson(res, 200, snapshots.compare(from, to));
        return true;
      }
      if (method === 'GET' && (m = /^\/intel\/reports\/files\/([^/]+)$/.exec(path))) {
        const { meta, bytes, mime } = files.download(project, decodeURIComponent(m[1]), rights);
        res.writeHead(200, { 'content-type': mime, 'content-length': bytes.length, 'content-disposition': `${url.searchParams.get('inline') === '1' && meta.format !== 'xlsx' && meta.format !== 'docx' ? 'inline' : 'attachment'}; filename="${meta.fileName.replace(/["\\\r\n]/g, '_')}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" });
        res.end(bytes);
        return true;
      }
      if ((m = /^\/intel\/reports\/(PIR-[\w-]{6,40})(\/[a-z-]+)?$/.exec(path))) {
        const id = m[1], sub = m[2] ?? '';
        if (method === 'GET' && !sub) {
          const ctx = ctxOf(project, req, queryCtx(url));
          const rev = url.searchParams.get('revision');
          sendJson(res, 200, { report: engine.get(ctx, id, rev ? Number(rev) : null) });
          return true;
        }
        if (method === 'POST' && sub === '/revise') {
          const body = await readBody(req, 64_000);
          const ctx = ctxOf(project, req, body?.context);
          const next = await engine.revise(ctx, id, body?.change ?? {});
          sendJson(res, 200, { report: engine.get(ctx, next.id, next.revision) });
          return true;
        }
        if (method === 'POST' && sub === '/export') {
          const body = await readBody(req, 8_000);
          const ctx = ctxOf(project, req, body?.context);
          const rep = engine.get(ctx, id, body?.revision ? Number(body.revision) : null);
          const t0 = Date.now();
          const out = await files.exportReport(project, rep, body?.formats ?? rep.scope.formats);
          sendJson(res, 200, { reportId: rep.id, revision: rep.revision, files: out, ms: Date.now() - t0 });
          return true;
        }
        if (method === 'POST' && sub === '/model-snapshot') {
          const body = await readBody(req, 9_000_000);
          const ctx = ctxOf(project, req, body?.context);
          const cur = engine.get(ctx, id);
          const ok = body?.image ? true : false;
          const meta = ok ? files.saveSnapshotImage(project, { id, revision: cur.revision + 1 }, body.image) : null;
          const s = v => String(v ?? '').slice(0, 300);
          const entry = { fileId: meta?.fileId ?? null, caption: s(body?.caption) || 'Model view', model: s(body?.model) || null, version: body?.version ?? null, record: s(body?.record) || null, status: s(body?.status) || null,
            elements: Array.isArray(body?.elements) ? body.elements.filter(g => /^[0-9A-Za-z_$]{22}$/.test(String(g))).slice(0, 500) : [], legend: Array.isArray(body?.legend) ? body.legend.slice(0, 8).map(l => ({ label: s(l?.label), color: /^#[0-9a-fA-F]{6}$/.test(l?.color ?? '') ? l.color : null })) : [],
            capturedAt: new Date().toISOString(), failure: ok ? null : s(body?.failure) || 'not captured', view: body?.view && typeof body.view === 'object' ? { isolated: Boolean(body.view.isolated), models: Array.isArray(body.view.models) ? body.view.models.map(String).slice(0, 8) : [] } : null };
          const next = await engine.revise(ctx, id, { modelSnapshot: entry });
          sendJson(res, 200, { report: engine.get(ctx, next.id, next.revision), snapshot: entry });
          return true;
        }
        throw new ApsError('NOT_FOUND', 404, 'Unknown report route.');
      }
      // ---- communication drafts
      if (method === 'GET' && path === '/intel/comms/types') { sendJson(res, 200, comms.types()); return true; }
      if (method === 'GET' && path === '/intel/comms') { sendJson(res, 200, { drafts: comms.list(ctxOf(project, req, queryCtx(url)), url.searchParams.get('report')) }); return true; }
      if (method === 'POST' && path === '/intel/comms') {
        const body = await readBody(req, 16_000);
        sendJson(res, 201, { draft: await comms.create(ctxOf(project, req, body?.context), body ?? {}, engine) });
        return true;
      }
      if ((m = /^\/intel\/comms\/(PIC-[\w-]{6,40})(\/[a-z]+)?$/.exec(path))) {
        const ctx = ctxOf(project, req, queryCtx(url));
        const id = m[1], sub = m[2] ?? '';
        if (method === 'GET' && !sub) { sendJson(res, 200, { draft: comms.get(ctx, id) }); return true; }
        if (method === 'PUT' && !sub) { sendJson(res, 200, { draft: comms.update(ctx, id, (await readBody(req, 64_000)) ?? {}) }); return true; }
        if (method === 'POST' && sub === '/copy') { sendJson(res, 201, { draft: comms.copy(ctx, id) }); return true; }
        if (method === 'GET' && sub === '/eml') {
          const { bytes, fileName } = await comms.eml(ctx, id);
          res.writeHead(200, { 'content-type': 'message/rfc822', 'content-length': bytes.length, 'content-disposition': `attachment; filename="${fileName}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
          res.end(bytes);
          return true;
        }
        throw new ApsError('NOT_FOUND', 404, 'Unknown draft route.');
      }
      throw new ApsError('NOT_FOUND', 404, 'Unknown report route.');
    } catch (error) { throw wrap(error); }
  }

  return { handle, engine, snapshots, files, comms, gmailAccess: projectOfReq => comms.gmailAccess({ ctxOf: req => { const project = projectOfReq(req); if (!project) throw new ApsError('NO_PROJECT', 409, 'No Project Intelligence project.'); return ctxOf(project, req, {}); } }) };
}
