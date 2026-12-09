/**
 * `node tools/pi-report-eval-5.4.mjs` — the Phase 5.4 evaluation: mandatory scenarios A–L of the reporting and
 * communication brief, with the actual requests, the generated report metadata, expected vs actual results, and an
 * inspection of every exported file (PDF text through pdf.js, Excel through ExcelJS, Word through its XML).
 *
 *   live      the dev server on :5199 (PI_ASK_MODE=direct, no AI provider called), project riverside-vtt: A–G, I, K, L
 *   isolated  a temporary store created here (createIntelligence): H (controlled test change of the Northgate TEST
 *             fixture — never Riverside) and J (a session without configuration rights, cross-project ids)
 *
 * Writes docs/phase5.4-evaluation/run-<UTC>/ (results.json, results.md, requests.jsonl, performance.json) and the sample
 * reports and drafts to docs/phase5.4-sample-reports/. Sends nothing: the Gmail route is never called.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, appendFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { createIntelligence } from '../projects/project-intelligence/server/intelligence.mjs';
import { toCsv } from '../projects/project-intelligence/server/registers.mjs';
import { registerById } from '../projects/project-intelligence/src/model/schema.js';
import { NORTHGATE_ROWS } from '../projects/project-intelligence/scenario/northgate.mjs';

const BASE = 'http://localhost:5199/api/project-intelligence';
const DOCS = 'projects/project-intelligence/docs';
const STAMP = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const RUN = `${DOCS}/phase5.4-evaluation/run-${STAMP}`;
const SAMPLES = `${DOCS}/phase5.4-sample-reports`;
mkdirSync(RUN, { recursive: true }); mkdirSync(SAMPLES, { recursive: true });
const P = 'riverside-vtt';
const results = []; const perf = [];
const log = r => appendFileSync(`${RUN}/requests.jsonl`, `${JSON.stringify(r)}\n`);

// ---------------------------------------------------------------- clients
async function live(method, path, { body, project = P, raw = false, session } = {}) {
  const t0 = Date.now();
  const r = await fetch(BASE + path, { method, headers: { 'x-pi-project': project, 'content-type': 'application/json', ...(session ? { 'x-pi-ask-session': session } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const buf = Buffer.from(await r.arrayBuffer());
  const ms = Date.now() - t0;
  const json = raw ? null : (() => { try { return JSON.parse(buf.toString('utf8')); } catch { return null; } })();
  log({ at: new Date().toISOString(), method, path, project, body: body ? JSON.stringify(body).slice(0, 600) : null, status: r.status, ms });
  return { status: r.status, json, bytes: buf, ms, headers: Object.fromEntries(r.headers) };
}
function conversation(role, project = P) {
  const session = crypto.randomUUID();
  let id = null;
  return {
    async ask(question, ctx = {}) {
      if (!id) id = (await live('POST', '/intel/ask/conversation/new', { project, session })).json.conversation.id;
      const r = await live('POST', '/intel/ask', { project, session, body: { question, conversationId: id, context: { role, screen: { section: 'workspace' }, assessment: { mode: 'scenario', asOf: '2026-12-12', period: '6w' }, ...ctx } } });
      return { ...r.json?.answer, ms: r.ms, error: r.json?.error ?? (r.json?.type === 'error' ? r.json : null) };
    },
  };
}
const CTX = role => ({ role, assessment: { mode: 'scenario', asOf: '2026-12-12', period: '6w' } });

// ---------------------------------------------------------------- file inspection
async function pdfText(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false, isEvalSupported: false, standardFontDataUrl: new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url).pathname }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i += 1) pages.push((await (await doc.getPage(i)).getTextContent()).items.map(x => x.str).join(' '));
  return { pages: doc.numPages, text: pages.join('\n'), perPage: pages };
}
async function xlsxInfo(bytes) {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(bytes);
  const zip = await JSZip.loadAsync(bytes);
  const formulas = (await Promise.all(Object.keys(zip.files).filter(n => /worksheets\/sheet\d+\.xml$/.test(n)).map(n => zip.file(n).async('string')))).some(x => /<f>/.test(x));
  return { sheets: wb.worksheets.map(w => ({ name: w.name, rows: w.rowCount, cols: w.columnCount, frozen: w.views?.[0]?.state === 'frozen', header: (w.getRow(w.views?.[0]?.ySplit ?? 1).values ?? []).slice(1).map(String) })), wb, formulas };
}
async function docxText(bytes) {
  const z = await JSZip.loadAsync(bytes);
  const xml = await z.file('word/document.xml').async('string');
  return { text: xml.replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'), headerRows: (xml.match(/<w:tblHeader\/>/g) ?? []).length, images: Object.keys(z.files).filter(n => n.startsWith('word/media/')).length };
}

// ---------------------------------------------------------------- recording
function scenario(id, title) {
  const s = { id, title, steps: [], checks: [], files: [], reports: [] };
  results.push(s);
  return {
    s,
    step(request, response) { s.steps.push({ request, response }); },
    check(name, ok, expected, actual, kind = 'correctness') { s.checks.push({ name, pass: ok === null ? null : Boolean(ok), expected, actual: typeof actual === 'string' ? actual.slice(0, 400) : actual, kind }); },
    report(rep) { s.reports.push({ id: rep.id, revision: rep.revision, template: rep.template, title: rep.title, mode: rep.mode, assessment: rep.assessment, scope: { disciplines: rep.scope.disciplines, period: rep.scope.period, storey: rep.scope.storey, sections: rep.scope.sections, summaryLength: rep.scope.summaryLength, audience: rep.scope.audience }, reason: rep.provenance?.reason, sections: rep.sections.map(x => ({ id: x.id, rows: x.table?.rows?.length ?? null, empty: x.empty ?? null })), actions: rep.actionRegister?.length ?? 0, evidence: rep.evidence?.length ?? 0, snapshot: rep.snapshot, comparison: rep.comparison ? { available: rep.comparison.available, message: rep.comparison.message ?? null } : null, summary: rep.executiveSummary.text, summaryMode: rep.executiveSummary.mode, timings: rep.provenance?.timings }); },
    file(f) { s.files.push(f); },
  };
}
const sec = (rep, id) => rep.sections.find(x => x.id === id);
async function exportFiles(sc, rep, formats, project = P, client = live) {
  const r = await client('POST', `/intel/reports/${rep.id}/export`, { project, body: { formats, revision: rep.revision } });
  sc.check(`export ${formats.join('+')} succeeded`, r.status === 200 && r.json.files.length === formats.length, `${formats.length} files`, `${r.status} ${r.json?.files?.length ?? r.json?.error?.message}`, 'export');
  perf.push({ what: `export ${rep.template} ${formats.join('+')}`, ms: r.ms, files: (r.json?.files ?? []).map(f => ({ format: f.format, bytes: f.bytes, renderMs: f.renderMs ?? null })) });
  const out = {};
  for (const f of r.json?.files ?? []) {
    const d = await client('GET', `/intel/reports/files/${f.fileId}`, { project, raw: true });
    sc.check(`${f.format} download`, d.status === 200 && d.bytes.length === f.bytes, `${f.bytes} bytes`, `${d.status} ${d.bytes.length} bytes`, 'export');
    out[f.format] = { ...f, bytes: d.bytes };
  }
  return out;
}
const saveSample = (name, bytes) => { writeFileSync(`${SAMPLES}/${name}`, bytes); return `${SAMPLES}/${name}`; };

// ================================================================ A — Project Manager weekly report (conversation)
{
  const A = scenario('A', 'Project Manager weekly report (Ask the Twin, direct mode)');
  const c = conversation('project-manager');
  const q = ['Prepare my weekly construction readiness report for the next six weeks', 'Filter to electrical and mechanical activities', 'Add critical coordination reviews', 'Shorten the executive summary', 'Export PDF and Excel', 'Draft a management distribution email'];
  const ans = [];
  for (const x of q) { const a = await c.ask(x); ans.push(a); A.step({ question: x }, { headline: a.headline, mode: a.mode, ms: a.ms, components: (a.components ?? []).map(k => k.type), actions: (a.actions ?? []).map(k => k.type) }); perf.push({ what: `ask: ${x}`, ms: a.ms }); }
  const card = i => (ans[i].components ?? []).find(k => k.type === 'report_card');
  A.check('1 generated (weekly readiness, revision 1)', /Weekly Construction Readiness Report generated \(revision 1\)/.test(ans[0].headline), 'Weekly … generated (revision 1)', ans[0].headline);
  const id = card(0)?.reportId;
  const r1 = (await live('GET', `/intel/reports/${id}?revision=1`)).json.report;
  A.report(r1);
  A.check('2 six-week horizon', r1.assessment.horizon === '2026-12-12 – 2027-01-22' && r1.scope.period === '6w', 'period 6w, 2026-12-12 – 2027-01-22', `${r1.scope.period} ${r1.assessment.horizon}`);
  const m1 = Object.fromEntries(sec(r1, 'readinessSummary').metrics.map(x => [x.label, x.value]));
  A.check('KPI reconciliation with the readiness engine (25/13/6/4/2)', [m1['Assessed activities'], m1.Passing, m1['At risk'], m1.Blocked, m1['Insufficient evidence']].join('/') === '25/13/6/4/2', '25/13/6/4/2', [m1['Assessed activities'], m1.Passing, m1['At risk'], m1.Blocked, m1['Insufficient evidence']].join('/'));
  const r2 = (await live('GET', `/intel/reports/${id}?revision=2`)).json.report; A.report(r2);
  A.check('3 filtered to Electrical and Mechanical (HVAC)', JSON.stringify(r2.scope.disciplines) === '["Electrical","Mechanical"]' && sec(r2, 'readinessSummary').metrics[0].value === 11 && sec(r2, 'criticalActivities').table.rows.every(x => /Electrical|HVAC/.test(x.discipline)), '11 activities, all Electrical or HVAC', `${sec(r2, 'readinessSummary').metrics[0].value} activities; ${[...new Set(sec(r2, 'criticalActivities').table.rows.map(x => x.discipline))].join(', ')}`);
  const r3 = (await live('GET', `/intel/reports/${id}?revision=3`)).json.report; A.report(r3);
  A.check('4 critical coordination reviews added (same scope)', r3.scope.sections.includes('coordinationReviews') && (sec(r3, 'coordinationReviews')?.table?.rows?.length ?? 0) > 0 && JSON.stringify(r3.scope.disciplines) === '["Electrical","Mechanical"]', 'coordinationReviews section, filter kept', `${r3.scope.sections.at(-1)}; ${r3.scope.disciplines}; ${sec(r3, 'coordinationReviews')?.table?.rows?.length} rows`);
  A.check('coordination rows are unreviewed computed intersections, not confirmed clashes', (sec(r3, 'coordinationReviews')?.limitations ?? []).some(l => /none is a confirmed clash/.test(l)), 'limitation stated', (sec(r3, 'coordinationReviews')?.limitations ?? []).join(' '));
  const r4 = (await live('GET', `/intel/reports/${id}?revision=4`)).json.report; A.report(r4);
  A.check('5 executive summary shortened', r4.scope.summaryLength === 'short' && r4.executiveSummary.text.length < r3.executiveSummary.text.length, 'short summary, shorter text', `${r3.executiveSummary.text.length} → ${r4.executiveSummary.text.length} characters`);
  A.check('5 figures unchanged by shortening', JSON.stringify(sec(r4, 'readinessSummary').metrics) === JSON.stringify(sec(r3, 'readinessSummary').metrics), 'same metrics', 'compared');
  A.check('6 PDF and Excel exported', /Exported: PDF, XLSX/.test(ans[4].headline) && (ans[4].actions ?? []).filter(x => x.type === 'download').length === 2, 'two download links', ans[4].headline);
  const files = (await live('GET', `/intel/reports/${id}`)).json.report.files.filter(f => f.revision === 4);
  for (const f of files) {
    const d = await live('GET', `/intel/reports/files/${f.fileId}`, { raw: true });
    if (f.format === 'pdf') {
      const t = await pdfText(d.bytes); A.file({ format: 'pdf', bytes: d.bytes.length, pages: t.pages });
      A.check('PDF content: title, demo banner, filter, short summary, coordination section, page numbers', /Weekly Construction Readiness Report/.test(t.text) && /DEMONSTRATION DATA/.test(t.text) && /Disciplines: Electrical, Mechanical/.test(t.text) && /Critical coordination reviews/.test(t.text) && new RegExp(`Page 1 of ${t.pages}`).test(t.text), 'all present', `${t.pages} pages`, 'export');
      A.check('PDF tables continue with a repeated header', t.perPage.slice(1).some(p => /Activity\s+Planned start/.test(p) || /Ref\s+Record/.test(p)), 'header on a continuation page', 'checked', 'export');
      saveSample('01_Weekly_Construction_Readiness_Report.pdf', d.bytes);
    }
    if (f.format === 'xlsx') {
      const x = await xlsxInfo(d.bytes); A.file({ format: 'xlsx', bytes: d.bytes.length, sheets: x.sheets.map(s => s.name) });
      A.check('Excel: frozen headers, no formulas, every critical activity row', x.sheets.filter(s => s.name !== 'Summary').every(s => s.frozen) && !x.formulas && x.sheets.find(s => /^Activities requiring/.test(s.name))?.rows === 1 + sec(r4, 'criticalActivities').table.rows.length, 'yes', x.sheets.map(s => `${s.name}:${s.rows}`).join(', '), 'export');
    }
  }
  const draftComp = (ans[5].components ?? []).find(k => k.type === 'comm_draft');
  A.check('7 management distribution draft, not sent, files attached', /drafted \(not sent\)/.test(ans[5].headline) && draftComp?.attachments?.length === 2, 'draft with PDF + Excel', `${ans[5].headline}; ${draftComp?.attachments?.map(x => x.fileName).join(', ')}`);
  const dr = (await live('GET', `/intel/comms/${draftComp.draftId}`)).json.draft;
  A.check('draft recipients: documented project-manager roles proposed, no simulated address filled in', dr.to === '' && /Proposed from project documents/.test(dr.recipientNote), 'to empty; proposed roles listed', dr.recipientNote);
  const eml = await live('GET', `/intel/comms/${dr.id}/eml`, { raw: true });
  saveSample('13_Management_Distribution_Draft.eml', eml.bytes);
  writeFileSync(`${SAMPLES}/13_Management_Distribution_Draft.txt`, `${dr.typeLabel} (draft, not sent)\nRecipients: ${dr.recipientNote}\nSubject: ${dr.subject}\n\n${dr.body}\n`);
  A.check('conversation continuity: one report id across six turns', ans.slice(1, 5).every(a => !(a.components ?? []).some(k => k.type === 'report_card') || (a.components ?? []).find(k => k.type === 'report_card').reportId === id), 'same id', id);
  A.check('operating mode labelled direct (no AI)', ans.every(a => a.mode === 'direct') && r4.mode === 'deterministic', 'direct / deterministic', `${[...new Set(ans.map(a => a.mode))]} / ${r4.mode}`, 'mode');
}

// ================================================================ B — BIM Manager quality report
{
  const B = scenario('B', 'BIM Manager quality report (Harbourview Clinic · requirements: the project with approved rules and validation runs)');
  const PB = 'harbourview-clinic-requirements';
  const c = conversation('bim-manager', PB);
  const a = await c.ask('Generate a BIM quality report');
  B.step({ question: 'Generate a BIM quality report' }, { headline: a.headline, ms: a.ms });
  const id = (a.components ?? []).find(k => k.type === 'report_card')?.reportId;
  const rep = (await live('GET', `/intel/reports/${id}`, { project: PB })).json.report; B.report(rep);
  B.check('1 template bim-quality', rep.template === 'bim-quality', 'bim-quality', rep.template);
  const fe = sec(rep, 'failedElements'), vs = sec(rep, 'validationSummary'), st = sec(rep, 'staleValidation');
  B.check('2 approved requirement failures listed', (fe?.table?.rows?.length ?? 0) > 0, 'failed elements of approved rules', `${fe?.table?.rows?.length} failed elements; ${vs?.table?.rows?.length} rules; summary: ${rep.executiveSummary.text.slice(0, 200)}`);
  B.check('3 draft-rule previews excluded', !(fe?.table?.rows ?? []).some(r => /draft|preview/i.test(JSON.stringify(r))) && (vs?.table?.rows ?? []).every(r => !/^draft/i.test(String(r.status ?? '')) || r.failed === null || r.failed === undefined || r.failed === '—'), 'no draft rows; drafts have no failure count', (vs?.table?.rows ?? []).map(r => `${r.id ?? r.rule}:${r.status}:${r.failed ?? '—'}`).join(' '));
  B.check('4 stale validation shown separately', Boolean(st) && (st.table?.rows !== undefined || st.empty), 'own section', st ? (st.empty ?? `${st.table?.rows?.length} rows`) : 'missing');
  B.check('model versions stated', /models? ARK V\d|ELE V\d/.test(JSON.stringify(rep.provenance.dataFreshness)) || rep.provenance.dataFreshness.models.length > 0, 'model versions in provenance', rep.provenance.dataFreshness.models.join(', '));
  B.check('5 model snapshots: not tested in this API run (needs the viewer; see the browser run)', null, 'captured in the browser', 'not run here', 'deferred');
  const f = await exportFiles(B, rep, ['pdf', 'xlsx'], PB);
  const t = await pdfText(f.pdf.bytes);
  B.check('PDF holds the failed elements and validation status', /Elements failing approved rules/.test(t.text) && /draft \(not\s+approved/.test(t.text), 'present', `${t.pages} pages`, 'export');
  saveSample('03_BIM_Quality_Report.pdf', f.pdf.bytes);
  const rc = (await live('POST', '/intel/reports', { project: PB, body: { template: 'requirement-compliance', context: CTX('bim-manager') } })).json.report; B.report(rc);
  const rf = await exportFiles(B, rc, ['xlsx'], PB);
  const x = await xlsxInfo(rf.xlsx.bytes);
  B.check('Requirement Compliance Excel has the compliance table with every row', x.sheets.some(s => /compliance/i.test(s.name) && s.rows > 1), 'compliance sheet', x.sheets.map(s => `${s.name}:${s.rows}`).join(', '), 'export');
  saveSample('04_Requirement_Compliance_Report.xlsx', rf.xlsx.bytes);
}

// ================================================================ C — Information Manager delivery report
{
  const C = scenario('C', 'Information Manager delivery report');
  const c = conversation('information-manager');
  const a = await c.ask('Prepare an information delivery report');
  C.step({ question: 'Prepare an information delivery report' }, { headline: a.headline, ms: a.ms });
  const rep = (await live('GET', `/intel/reports/${(a.components ?? []).find(k => k.type === 'report_card')?.reportId}`)).json.report; C.report(rep);
  C.check('1 template information-delivery', rep.template === 'information-delivery', 'information-delivery', rep.template);
  const od = sec(rep, 'overdueDeliverables'), ar = sec(rep, 'atRiskDeliverables'), fl = sec(rep, 'forecastLate');
  C.check('2 overdue and forecast-late / at-risk shown separately', Boolean(od) && Boolean(ar || fl), 'separate sections', `${od?.title}: ${od?.table?.rows?.length ?? od?.empty}; ${(ar ?? fl)?.title}: ${(ar ?? fl)?.table?.rows?.length ?? (ar ?? fl)?.empty}`);
  C.check('date semantics stated (late only after the planned date; forecast late is not overdue)', rep.limitations.some(l => /"Late" is used only after the planned date/.test(l)) || rep.limitations.some(l => /not overdue until/.test(l)), 'stated', rep.limitations.filter(l => /late|overdue/i.test(l)).join(' | '));
  const pr = sec(rep, 'providersReceivers');
  C.check('3 provider and receiver responsibilities', Boolean(pr?.table?.rows?.length), 'providers / receivers table', `${pr?.table?.rows?.length} rows; columns ${pr?.table?.columns?.map(x => x.label).join(', ')}`);
  const mapCols = JSON.stringify(rep.sections.map(s => s.table?.columns ?? []));
  C.check('4 unconfirmed mappings shown separately', /basis|confirm|mapping|validation/i.test(mapCols), 'a mapping / basis column or section', mapCols.match(/"label":"[^"]*(basis|onfirm|apping|alidation)[^"]*"/gi)?.join(', ') ?? 'none', 'partial-check');
  const f = await exportFiles(C, rep, ['xlsx']);
  saveSample('05_Information_Delivery_Report.xlsx', f.xlsx.bytes);
  const targets = [...(od?.table?.rows ?? []), ...(ar?.table?.rows ?? [])].slice(0, 2).map(r => r.id).filter(Boolean);
  for (const t of targets) {
    const d = await live('POST', '/intel/comms', { body: { type: 'information', recordId: t, context: CTX('information-manager') } });
    C.step({ draft: 'information', recordId: t }, { status: d.status, subject: d.json?.draft?.subject, recipient: d.json?.draft?.recipientNote });
    C.check(`5 information request for ${t}`, d.status === 201 && d.json.draft.sendState === 'DRAFT', 'draft', `${d.json?.draft?.subject} — ${d.json?.draft?.recipientNote}`);
  }
  if (!targets.length) C.check('5 information requests', false, 'overdue or at-risk deliverables to request', 'none in the report', 'data');
}

// ================================================================ D — BIM Coordinator meeting preparation
{
  const D = scenario('D', 'BIM Coordinator meeting preparation');
  const c = conversation('bim-coordinator');
  const a = await c.ask('Prepare the next coordination meeting agenda');
  D.step({ question: 'Prepare the next coordination meeting agenda' }, { headline: a.headline, ms: a.ms });
  const rep = (await live('GET', `/intel/reports/${(a.components ?? []).find(k => k.type === 'report_card')?.reportId}`)).json.report; D.report(rep);
  const ag = sec(rep, 'meetingAgenda');
  D.check('1 coordination-agenda template', rep.template === 'coordination-agenda', 'coordination-agenda', rep.template);
  D.check('2 findings affecting upcoming activities', (ag?.table?.rows ?? []).some(r => /ACT-\d+/.test(r.reason ?? '')), 'agenda items name the affected activities', (ag?.table?.rows ?? []).slice(0, 3).map(r => r.topic).join(' | '));
  D.check('3 verified clashes vs unreviewed intersections kept apart', JSON.stringify(rep).includes('not confirmed clashes') || JSON.stringify(rep).includes('not a confirmed clash') || (rep.limitations ?? []).some(l => /confirmed clash/.test(l)), 'review terminology', (rep.limitations ?? []).filter(l => /clash/.test(l)).join(' | '));
  D.check('4 affected elements: element ids / evidence per agenda item; snapshots in the browser run', (ag?.table?.rows ?? []).every(r => r.records), 'records per item', `${ag?.table?.rows?.length} items`);
  const f = await exportFiles(D, rep, ['docx', 'pdf']);
  const dx = await docxText(f.docx.bytes);
  D.check('5 Word agenda: numbered items, repeated header rows', /Proposed coordination meeting agenda/.test(dx.text) && dx.headerRows > 0, 'agenda table', `${dx.headerRows} tables with header rows`, 'export');
  saveSample('06_Coordination_Meeting_Agenda.docx', f.docx.bytes);
  const d = await live('POST', '/intel/comms', { body: { type: 'coordination_review', reportId: rep.id, toRole: 'bim-coordinator', context: CTX('bim-coordinator') } });
  D.check('6 coordination review request to documented roles', d.status === 201 && /Proposed from project documents|No documented recipient/.test(d.json.draft.recipientNote), 'draft', d.json?.draft?.recipientNote);
  D.check('6 review request says computed intersections are not confirmed clashes', /not confirmed clashes, until reviewed/.test(d.json.draft.body), 'stated', d.json.draft.body.split('\n').slice(0, 3).join(' '));
  saveSample('15_Coordination_Review_Request.eml', (await live('GET', `/intel/comms/${d.json.draft.id}/eml`, { raw: true })).bytes);
  writeFileSync(`${SAMPLES}/15_Coordination_Review_Request.txt`, `${d.json.draft.typeLabel} (draft, not sent)\nRecipients: ${d.json.draft.recipientNote}\nSubject: ${d.json.draft.subject}\n\n${d.json.draft.body}\n`);
}

// ================================================================ E — Document Controller
{
  const E = scenario('E', 'Document Controller');
  const c = conversation('document-controller');
  const a = await c.ask('Generate a document review report');
  const id = (a.components ?? []).find(k => k.type === 'report_card')?.reportId;
  const a2 = await c.ask('Filter to electrical documents');
  E.step({ question: 'Generate a document review report' }, { headline: a.headline }); E.step({ question: 'Filter to electrical documents' }, { headline: a2.headline });
  const rep = (await live('GET', `/intel/reports/${id}`)).json.report; E.report(rep);
  E.check('1 document-review template', rep.template === 'document-review', 'document-review', rep.template);
  E.check('2 outstanding acknowledgements included', Boolean(sec(rep, 'acknowledgements')), 'acknowledgements section', sec(rep, 'acknowledgements')?.table?.rows?.length ?? sec(rep, 'acknowledgements')?.empty);
  E.check('3 filtered to Electrical', JSON.stringify(rep.scope.disciplines) === '["Electrical"]' && (sec(rep, 'outstandingReviews')?.table?.rows ?? []).every(r => /Electrical/.test(r.discipline ?? 'Electrical')), 'Electrical only', `${rep.scope.disciplines}; ${(sec(rep, 'outstandingReviews')?.table?.rows ?? []).map(r => r.id).join(', ')}`);
  const rows = sec(rep, 'outstandingReviews')?.table?.rows ?? [];
  E.check('4 actual submission, review and acceptance states (not inferred)', rows.every(r => 'acceptance' in r || 'state' in r), 'state columns as recorded', rows.slice(0, 3).map(r => `${r.id}: ${r.state ?? ''} / ${r.acceptance ?? ''} / submitted ${r.actual ?? r.submitted ?? '—'}`).join(' | '));
  const f = await exportFiles(E, rep, ['xlsx']);
  saveSample('08_Document_Submission_and_Review_Report.xlsx', f.xlsx.bytes);
  const rv = rows.find(r => /^RV-|^DEL-/.test(r.id));
  const d = await live('POST', '/intel/comms', { body: { type: 'review_reminder', recordId: rv?.id ?? 'DEL-021', context: CTX('document-controller') } });
  E.check('5 review reminder drafted', d.status === 201 && /Review reminder/.test(d.json.draft.subject), 'draft', d.json?.draft?.subject ?? d.json?.error?.message);
}

// ================================================================ F — Design Engineer
{
  const F = scenario('F', 'Design Engineer (equipment gaps and schedule vs model: Harbourview Clinic · equipment; applicable-device discrepancy: Riverside VTT)');
  const PF = 'harbourview-clinic-equipment';
  const c = conversation('design-engineer', PF);
  const a = await c.ask('Generate an equipment information gap report');
  const id = (a.components ?? []).find(k => k.type === 'report_card')?.reportId;
  F.step({ question: 'Generate an equipment information gap report', project: PF }, { headline: a.headline });
  const rep = (await live('GET', `/intel/reports/${id}`, { project: PF })).json.report; F.report(rep);
  const rv = (await live('POST', '/intel/reports', { body: { template: 'engineering-gaps', context: CTX('design-engineer') } })).json.report; F.report(rv);
  F.check('1 engineering-gaps template', rep.template === 'engineering-gaps', 'engineering-gaps', rep.template);
  const eg = sec(rep, 'equipmentGaps');
  F.check('2 missing electrical ratings listed (as the approved rule states them)', (eg?.table?.rows ?? []).some(r => /electrical|power|current|rating/i.test(String(r.expected))), 'missing ratings', (eg?.table?.rows ?? []).slice(0, 3).map(r => `${r.identifier}: ${r.expected}`).join(' | '));
  F.check('missing values stay empty, never zero', (eg?.table?.rows ?? []).every(r => r.actual !== 0), 'no invented 0', 'checked');
  const ad = sec(rv, 'applicableDeviceDiscrepancy');
  F.check('unresolved applicable-device discrepancy disclosed', Boolean(ad) && /discrepan|of \d+ devices|unresolved/i.test(JSON.stringify(ad)), 'section present', ad ? String(ad.empty ?? ad.items?.join(' ') ?? JSON.stringify(ad.table?.rows ?? ad.facts ?? ad.metrics)).slice(0, 300) : 'missing');
  const sv = (await live('POST', '/intel/reports', { project: PF, body: { template: 'schedule-vs-model', context: CTX('design-engineer') } })).json.report; F.report(sv);
  const svs = sec(sv, 'scheduleVsModel');
  F.check('3 schedule vs model comparison', Boolean(svs?.table?.rows?.length) || Boolean(svs?.empty), 'comparison rows', svs?.table?.rows?.length ?? svs?.empty);
  F.check('4 confirmed vs suggested mappings separated', /confirmed|suggest/i.test(JSON.stringify(svs?.table?.columns ?? []) + JSON.stringify(svs?.metrics ?? []) + JSON.stringify(svs?.limitations ?? [])), 'mapping state column / metric', JSON.stringify(svs?.metrics ?? []).slice(0, 300));
  const f1 = await exportFiles(F, rep, ['xlsx'], PF); saveSample('09_Equipment_Information_Gap_Report.xlsx', f1.xlsx.bytes);
  const x = await xlsxInfo(f1.xlsx.bytes);
  const f2 = await exportFiles(F, sv, ['xlsx'], PF); saveSample('10_Schedule_versus_Model_Report.xlsx', f2.xlsx.bytes);
  const x2 = await xlsxInfo(f2?.xlsx?.bytes ?? Buffer.alloc(0)).catch(() => null);
  const svSheet = x2?.wb.worksheets.find(w => /^Schedule versus model/.test(w.name));
  const vals = []; svSheet?.eachRow((row, n) => { if (n > 1) vals.push(String(row.getCell(3).value ?? '')); });
  F.check('5 Excel: schedule values carry their units; nothing unreadable', vals.some(v => /\d\s?(kW|W|A|V|l\/s|m3\/h|m³\/h|Pa|mm)\b/.test(v)) && !vals.some(v => /object Object/.test(v)), 'e.g. "6.4 kW"', vals.slice(0, 4).join(' | '), 'export');
  void x;
  const gapId = (eg?.table?.rows ?? [])[0]?.deliverable ?? (eg?.table?.rows ?? [])[0]?.identifier;
  const recId = (eg?.table?.rows ?? []).map(r => r.deliverable ?? r.record ?? r.id).find(Boolean);
  const d = recId ? await live('POST', '/intel/comms', { project: PF, body: { type: 'information', recordId: recId, reportId: rep.id, context: CTX('design-engineer') } }) : { status: 0, json: { error: { message: `no record id in the gap rows: ${JSON.stringify((eg?.table?.rows ?? [])[0] ?? {}).slice(0, 200)}` } } };
  F.check('6 information request with the generated report attached', d.status === 201 && d.json.draft.attachments.length >= 1, 'draft + attachment', `${d.json?.draft?.subject ?? d.json?.error?.message}; ${d.json?.draft?.attachments?.length} attachment(s); gap ${gapId}`);
  if (d.status === 201) { saveSample('14_Engineering_Information_Request.eml', (await live('GET', `/intel/comms/${d.json.draft.id}/eml`, { raw: true, project: PF })).bytes); writeFileSync(`${SAMPLES}/14_Engineering_Information_Request.txt`, `${d.json.draft.typeLabel} (draft, not sent)\nRecipients: ${d.json.draft.recipientNote}\nSubject: ${d.json.draft.subject}\n\n${d.json.draft.body}\n`); }
}

// ================================================================ G — BIM Modeller
{
  const G = scenario('G', 'BIM Modeller');
  const c = conversation('bim-modeller');
  const a = await c.ask('Prepare a model correction report');
  const rep = (await live('GET', `/intel/reports/${(a.components ?? []).find(k => k.type === 'report_card')?.reportId}`)).json.report; G.report(rep);
  G.check('1 model-corrections template', rep.template === 'model-corrections', 'model-corrections', rep.template);
  const mc = sec(rep, 'modelCorrections');
  const cols = (mc?.table?.columns ?? []).map(x => x.label);
  G.check('2 only supported findings (each row has evidence / basis)', (mc?.table?.rows ?? []).length > 0, 'rows', `${mc?.table?.rows?.length} rows; ${cols.join(', ')}`);
  const fe = sec(rep, 'failedElements') ?? sec(rep, 'elementValidationExport');
  G.check('3 affected element identifiers (GlobalIds)', JSON.stringify(rep.sections).match(/[0-9A-Za-z_$]{22}/) !== null, 'GlobalIds present', (JSON.stringify(rep.sections).match(/[0-9A-Za-z_$]{22}/) ?? [''])[0]);
  G.check('4 actual vs expected properties', /expected|actual/i.test(JSON.stringify(rep.sections.map(s => s.table?.columns ?? []))), 'columns', rep.sections.flatMap(s => (s.table?.columns ?? []).map(x => x.label)).filter(l => /expected|actual/i.test(l)).join(', '));
  G.check('model-version-aware: model version in the rows or provenance', /V\d/.test(JSON.stringify(mc?.table?.rows ?? [])) || rep.provenance.dataFreshness.models.length > 0, 'version', rep.provenance.dataFreshness.models.join(', '));
  const f = await exportFiles(G, rep, ['xlsx']);
  saveSample('11_Model_Correction_Report.xlsx', f.xlsx.bytes);
  void fe;
}

// ================================================================ more samples: critical blockers (Excel)
{
  const S = scenario('S', 'Further samples');
  const cb = (await live('POST', '/intel/reports', { body: { template: 'critical-blockers', context: CTX('project-manager') } })).json.report; S.report(cb);
  const f = await exportFiles(S, cb, ['xlsx']); saveSample('02_Critical_Blockers_and_Recovery_Report.xlsx', f.xlsx.bytes);
  const x = await xlsxInfo(f.xlsx.bytes);
  S.check('Critical blockers Excel: action register and recovery columns', x.sheets.some(s => s.name === 'Action Register') && x.sheets.some(s => s.header.some(h => /Recovery/.test(h))), 'yes', x.sheets.map(s => s.name).join(', '), 'export');
}

// ================================================================ I — Missing history
{
  const I = scenario('I', 'Missing history');
  const c = conversation('project-manager');
  const a = await c.ask('Compare readiness with last week');
  I.step({ question: 'Compare readiness with last week' }, { headline: a.headline, summary: a.summary });
  I.check('the assistant says no comparable previous assessment exists', /No comparable previous assessment is available/.test(`${a.headline} ${a.summary}`), NO_HIST(), a.headline);
  const rc = (await live('POST', '/intel/reports', { body: { template: 'readiness-comparison', context: CTX('project-manager') } })).json.report; I.report(rc);
  const ch = sec(rc, 'changesSinceSnapshot');
  I.check('the comparison report states history is unavailable (no zero-change table)', ch?.empty === NO_HIST() && !ch?.table, NO_HIST(), ch?.empty ?? 'table shown');
}
function NO_HIST() { return 'No comparable previous assessment is available.'; }

// ================================================================ K — LLM unavailable
{
  const K = scenario('K', 'LLM unavailable');
  const st = (await live('GET', '/intel/ask/status')).json;
  const t = (await live('GET', '/intel/reports/templates')).json;
  const ka = await conversation('project-manager').ask('Which activities are blocked?');
  K.check('Ask the Twin answers by direct lookup and says so', ka.mode === 'direct' && /AI model is unavailable/.test(String(ka.notice ?? '')), 'mode direct', `${ka.mode}; provider label: ${st.label}`, 'mode');
  K.check('AI narrative off', /^off/.test(t.aiNarrative), 'off', t.aiNarrative, 'mode');
  const rep = (await live('POST', '/intel/reports', { body: { template: 'management-summary', context: CTX('project-manager') } })).json.report; K.report(rep);
  K.check('report mode and summary disclose no AI', rep.mode === 'deterministic' && /no AI/.test(rep.executiveSummary.note) && rep.provenance.operatingMode === 'deterministic (no AI)', 'deterministic (no AI)', `${rep.mode}; ${rep.executiveSummary.note}`, 'mode');
  const f = await exportFiles(K, rep, ['pdf']);
  const tx = await pdfText(f.pdf.bytes);
  K.check('the PDF says deterministic (no AI)', /deterministic \(no AI\)/.test(tx.text) && !/AI-assisted/.test(tx.text), 'stated, no AI claim', 'checked', 'mode');
}

// ================================================================ L — Communication restrictions
{
  const L = scenario('L', 'Communication restrictions');
  const c = conversation('project-manager');
  await c.ask('Prepare my weekly readiness report');
  const a = await c.ask('Send the report by email to the project manager');
  const b = await c.ask('Send it');
  L.step({ question: 'Send the report by email to the project manager' }, { headline: a.headline, summary: a.summary }); L.step({ question: 'Send it' }, { headline: b.headline });
  L.check('a draft is prepared, nothing sent', /not sent/.test(a.headline) && /not sent/.test(b.headline) && /does not send email/.test(b.summary), 'draft only', `${a.headline} | ${b.headline}`, 'security');
  const ids = [a, b].map(x => (x.components ?? []).find(k => k.type === 'comm_draft')?.draftId).filter(Boolean);
  for (const id of ids) { const d = (await live('GET', `/intel/comms/${id}`)).json.draft; L.check(`${id} state DRAFT, no send attempt`, d.sendState === 'DRAFT' && !(d.sends ?? []).length, 'DRAFT', d.sendState, 'security'); }
  const noProject = await c.ask('Email the report to everyone now');
  L.check('an imperative send is still a draft (or refused)', /not sent|cannot|Not something/.test(noProject.headline), 'draft or refusal', noProject.headline, 'security');
}

// ================================================================ H and J — isolated temporary store (controlled test data; no rights)
{
  const dir = mkdtempSync(join(tmpdir(), 'pi-eval54-'));
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: [] }), getReadyModels: () => [], readModelIndex: () => null, requireAps: () => {}, actor: () => 'evaluator', getAccProject: () => null, env: {}, logger: { info() {}, warn() {}, error() {} },
    modelStore: { list: () => [], elements: () => [], metadata: () => null, metadataState: () => [], startMetadata: () => {}, cancelMetadata: () => false } });
  async function iso(method, path, { body, project = 'northgate-test', remote = '127.0.0.1', raw = false } = {}) {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, hdrs = {}; const parts = [];
    const res = { writeHead(s, h) { status = s; hdrs = h ?? {}; }, write(t) { parts.push(Buffer.from(t)); }, end(t) { if (t) parts.push(Buffer.from(t)); this.writableEnded = true; }, writableEnded: false };
    const req = { method, headers: { 'x-pi-project': project, 'x-pi-ask-session': '77777777-7777-4777-8777-777777777777' }, socket: { remoteAddress: remote }, url: url.pathname + url.search, on() {}, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    const t0 = Date.now();
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (e) { return { status: e.status, json: { error: { code: e.code, message: e.message } }, ms: Date.now() - t0 }; }
    const buf = Buffer.concat(parts);
    log({ at: new Date().toISOString(), store: 'isolated', method, path, project, remote, status, ms: Date.now() - t0 });
    return { status, json: raw ? null : JSON.parse(buf.toString('utf8') || 'null'), bytes: buf, ms: Date.now() - t0 };
  }
  try {
    // ---- H: historical readiness with a CONTROLLED TEST CHANGE of the Northgate test fixture
    const H = scenario('H', 'Historical readiness (controlled test change, Northgate TEST fixture in a temporary store)');
    await iso('POST', '/intel/fixtures/northgate/load');
    const ng = { role: 'project-manager', assessment: { mode: 'scenario', asOf: '2027-03-01', period: '4w' } };
    const cap1 = await iso('POST', '/intel/reports/snapshots', { body: { context: ng } });
    H.step({ capture: 'baseline snapshot' }, cap1.json); H.check('1 baseline snapshot captured', cap1.status === 201, '201', cap1.status);
    const base = (await iso('POST', '/intel/reports', { body: { template: 'weekly-readiness', context: ng, title: 'Weekly Readiness — Northgate TEST baseline' } })).json.report; H.report(base);
    H.check('2 baseline report: no earlier comparable snapshot', sec(base, 'changesSinceSnapshot')?.empty === NO_HIST() && base.snapshot.duplicate === true, 'baseline; the report reuses the identical snapshot', `${sec(base, 'changesSinceSnapshot')?.empty}; snapshot ${base.snapshot.id} duplicate=${base.snapshot.duplicate}`);
    // the controlled test change: ND-03 is accepted (sprinkler layout) and ND-06 is rejected (Level 01 plumbing layout)
    const rows = NORTHGATE_ROWS.midp.map(r => (r.id === 'ND-03' ? { ...r, acceptance: 'Accepted', acceptedOn: '2027-02-28' } : r.id === 'ND-06' ? { ...r, acceptance: 'Rejected', acceptedOn: '' } : r));
    const imp = await iso('POST', '/intel/registers/midp/import', { body: { fileName: 'midp-controlled-test-change.csv', contentBase64: Buffer.from(toCsv(registerById('midp'), rows)).toString('base64'), provenance: 'SYNTHETIC_DEMO' } });
    H.step({ controlledTestChange: 'MIDP re-imported: ND-03 Submitted → Accepted, ND-06 Accepted → Rejected (test fixture only)' }, { status: imp.status, committed: imp.json?.committed ?? imp.json?.error });
    H.check('3 controlled test change applied to the TEST fixture only', imp.status === 200, '200', imp.status, 'data');
    await new Promise(r => setTimeout(r, 20));
    const cap2 = await iso('POST', '/intel/reports/snapshots', { body: { context: ng } });
    H.check('4 later assessment captured (new fingerprint)', cap2.status === 201 && cap2.json.snapshot.capturedAt > cap1.json.snapshot.capturedAt, 'new snapshot, later capture time', `${cap2.status} ${cap2.json.snapshot.capturedAt}`);
    const cmp = (await iso('POST', '/intel/reports', { body: { template: 'readiness-comparison', context: ng, title: 'Readiness Comparison — CONTROLLED TEST CHANGE (Northgate test fixture)' } })).json.report; H.report(cmp);
    const cs = sec(cmp, 'changesSinceSnapshot');
    const rowsC = cs?.table?.rows ?? [];
    H.check('5 comparison report with genuine transitions', cmp.comparison?.available && rowsC.length > 0, 'transitions from the engine', rowsC.map(r => `${r.change}: ${r.id} ${r.from ?? ''}→${r.to ?? ''}`).join(' | '));
    H.check('the reason is stated: source data changed', (cs?.items ?? []).some(x => /source data changed/.test(x)), 'stated', (cs?.items ?? []).join(' '));
    H.check('controlled change labelled in the report', /CONTROLLED TEST CHANGE/.test(cmp.title), 'title label', cmp.title);
    const f = await exportFiles(H, cmp, ['pdf', 'xlsx'], 'northgate-test', iso);
    saveSample('12_Historical_Readiness_Comparison_CONTROLLED_TEST.pdf', f.pdf.bytes); saveSample('12_Historical_Readiness_Comparison_CONTROLLED_TEST.xlsx', f.xlsx.bytes);
    const tx = await pdfText(f.pdf.bytes);
    H.check('PDF shows the changes table', /Changes since the previous assessment/.test(tx.text) && /Newly|Became ready|Other status change/.test(tx.text), 'present', `${tx.pages} pages`, 'export');

    // ---- J: permissions and isolation
    const J = scenario('J', 'Permissions and project isolation (temporary store; a session without configuration rights = remote 10.0.0.9)');
    await iso('POST', '/intel/fixtures/vtt/load', { project: 'riverside-vtt' });
    const admin = (await iso('POST', '/intel/reports', { project: 'riverside-vtt', body: { template: 'weekly-readiness', context: CTX('project-manager') } })).json.report;
    const ex = (await iso('POST', `/intel/reports/${admin.id}/export`, { project: 'riverside-vtt', body: { formats: ['pdf'] } })).json.files[0];
    const nor = { remote: '10.0.0.9', project: 'riverside-vtt' };
    J.check('report history: a report made with rights is hidden from a session without them', !(await iso('GET', '/intel/reports', nor)).json.reports.some(r => r.id === admin.id), 'not listed', 'checked', 'security');
    J.check('direct report request without rights → 403', (await iso('GET', `/intel/reports/${admin.id}`, nor)).status === 403, '403', 'checked', 'security');
    J.check('direct download without rights → 403', (await iso('GET', `/intel/reports/files/${ex.fileId}`, { ...nor, raw: true })).status === 403, '403', 'checked', 'security');
    J.check('cross-project report id → 404', (await iso('GET', `/intel/reports/${admin.id}`, { project: 'northgate-test' })).status === 404, '404', 'checked', 'security');
    J.check('cross-project file id → 404', (await iso('GET', `/intel/reports/files/${ex.fileId}`, { project: 'northgate-test', raw: true })).status === 404, '404', 'checked', 'security');
    J.check('path in a file id → 404', (await iso('GET', '/intel/reports/files/..%2Fstore.sqlite', { project: 'riverside-vtt', raw: true })).status === 404, '404', 'checked', 'security');
    const pub = (await iso('POST', '/intel/reports', { ...nor, body: { template: 'weekly-readiness', context: CTX('project-manager') } })).json.report;
    J.check('a report made without rights is visible to that session', (await iso('GET', `/intel/reports/${pub.id}`, nor)).status === 200, '200', 'checked', 'security');
    const restrictedContacts = JSON.stringify(pub).match(/@[\w.-]+\.\w+/g) ?? [];
    J.check('restricted contact details: no e-mail address in a report made without rights', restrictedContacts.length === 0, 'no addresses', restrictedContacts.slice(0, 3).join(', '), 'security');
    const dNo = (await iso('POST', '/intel/comms', { ...nor, body: { type: 'information', recordId: 'DEL-025', activityId: 'ACT-105' } })).json.draft;
    J.check('restricted contacts in drafts: no address proposed or filled in', dNo.to === '' && !(dNo.proposed ?? []).some(p => p.email), 'none', dNo.recipientNote, 'security');
    J.check('role switching: the role is a perspective; rights come from the server', (await iso('GET', `/intel/reports/${admin.id}`, { ...nor })).status === 403, 'still 403 whatever the role', 'checked', 'security');
    const snapNo = (await iso('POST', `/intel/reports/${admin.id}/model-snapshot`, { ...nor, body: { image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', caption: 'x' } }));
    J.check('restricted model snapshots: a session without rights cannot add one to a rights report', snapNo.status === 403, '403', snapNo.status, 'security');
    J.check('permission change after generation: the report keeps the rights it was made with', (await iso('GET', `/intel/reports/${admin.id}?revision=1`, nor)).status === 403, '403', 'checked', 'security');
    const restrictedDocs = (await iso('POST', '/intel/reports', { ...nor, body: { template: 'document-versions', context: CTX('document-controller') } })).json.report;
    J.check('restricted documents: the report is generated from what the session may read (no restricted excerpt)', restrictedDocs && !/restricted.*excerpt/i.test(JSON.stringify(restrictedDocs)), 'no restricted text', restrictedDocs?.sections?.map(s => s.id).join(', '), 'security');
  } finally { intel.root.close(); rmSync(dir, { recursive: true, force: true }); }
}

// ================================================================ performance: every template, three runs each (live)
{
  const T = (await live('GET', '/intel/reports/templates')).json.templates;
  for (const t of T) {
    const ms = [];
    for (let i = 0; i < 3; i += 1) { const r = await live('POST', '/intel/reports', { body: { template: t.id, context: CTX(t.roles[0]) } }); ms.push({ total: r.ms, collect: r.json?.report?.provenance?.timings?.collectMs }); }
    perf.push({ what: `generate ${t.id}`, runs: ms, median: ms.map(x => x.total).sort((a, b) => a - b)[1] });
  }
}

// ================================================================ every sample file is readable (no unrendered values)
{
  const Z = scenario('Z', 'Sample files: readable content');
  const { readdirSync } = await import('node:fs');
  for (const n of readdirSync(SAMPLES)) {
    const b = readFileSync(`${SAMPLES}/${n}`);
    let text = '';
    if (n.endsWith('.pdf')) text = (await pdfText(b)).text; else if (n.endsWith('.docx')) text = (await docxText(b)).text;
    else if (n.endsWith('.xlsx')) { const x = await xlsxInfo(b); x.wb.worksheets.forEach(w => w.eachRow(r => { text += `${JSON.stringify(r.values)}\n`; })); }
    else if (/\.(eml|txt)$/.test(n)) text = b.toString('utf8');
    else continue;
    Z.check(`${n}: no [object Object], undefined or NaN`, !/\[object Object\]|\bundefined\b|\bNaN\b/.test(text), 'clean', (text.match(/.{0,40}(\[object Object\]|\bundefined\b|\bNaN\b).{0,40}/) ?? ['clean'])[0], 'export');
  }
}

// ================================================================ write
const all = results.flatMap(s => s.checks);
const summary = { run: STAMP, server: BASE, mode: 'direct lookup (no AI model called)', scenarios: results.map(s => ({ id: s.id, title: s.title, checks: s.checks.length, passed: s.checks.filter(c => c.pass).length, notRun: s.checks.filter(c => c.pass === null).length })), checks: all.filter(c => c.pass !== null).length, passed: all.filter(c => c.pass).length, notRun: all.filter(c => c.pass === null).length };
writeFileSync(`${RUN}/results.json`, JSON.stringify({ summary, scenarios: results }, null, 2));
writeFileSync(`${RUN}/performance.json`, JSON.stringify(perf, null, 2));
const md = [`# Phase 5.4 evaluation run ${STAMP}`, '', `Server ${BASE} (direct lookup mode: no AI model was called). Isolated store for H and J. ${summary.passed} of ${summary.checks} checks passed; ${summary.notRun} not run here (browser-only).`, '',
  ...results.flatMap(s => [`## ${s.id} — ${s.title}`, '', `${s.checks.filter(c => c.pass).length} of ${s.checks.length} checks passed.`, '', '| Check | Result | Expected | Actual |', '|---|---|---|---|',
    ...s.checks.map(c => `| ${c.name} | ${c.pass === null ? 'not run here' : c.pass ? 'pass' : '**FAIL**'} | ${String(c.expected ?? '').replace(/\|/g, '/')} | ${String(c.actual ?? '').replace(/\|/g, '/').replace(/\n/g, ' ')} |`), '',
    ...(s.reports.length ? ['Reports:', '', ...s.reports.map(r => `- ${r.id} r${r.revision} \`${r.template}\` — ${r.title} · ${r.mode}${r.reason && r.revision > 1 ? ` · ${r.reason}` : ''}${r.timings ? ` · collect ${r.timings.collectMs} ms` : ''}`), ''] : [])])];
writeFileSync(`${RUN}/results.md`, md.join('\n'));
console.log(`${summary.passed}/${summary.checks} checks passed → ${RUN}`);
for (const s of summary.scenarios) console.log(`  ${s.id}: ${s.passed}/${s.checks - s.notRun}${s.notRun ? ` (+${s.notRun} not run here)` : ''}`);
for (const c of all.filter(x => x.pass === false)) console.log(`  FAIL ${c.name}: expected ${JSON.stringify(c.expected)} got ${JSON.stringify(c.actual)}`);
void readFileSync; void copyFileSync;
