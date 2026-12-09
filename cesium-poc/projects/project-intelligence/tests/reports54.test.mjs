/**
 * Phase 5.4 reports and communication. Deterministic: every report is generated from the fixtures in a temporary store
 * through the real routes; no AI provider is called (a mocked provider covers the AI-narrative checks). Gmail sending is
 * exercised with fake Google clients of the real clients' shape: nothing leaves the process.
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { createIntelligence } from '../server/intelligence.mjs';
import { TEMPLATES, templateById, templateFromWords, defaultTemplateFor } from '../server/reports/templates.mjs';
import { SECTIONS } from '../server/reports/sections.mjs';
import { NO_HISTORY } from '../server/reports/snapshots.mjs';
import { renderXlsx, safeCell } from '../server/reports/render/xlsx.mjs';
import { renderDocx } from '../server/reports/render/docx.mjs';
import { renderPdf, pdfText } from '../server/reports/render/pdf.mjs';
import { composeReportAccess, isPiDraft } from '../server/reports/gmailBridge.mjs';
import { parseReportChange, reportIntentOf } from '../server/ask/fallback.mjs';
import { createGmailApi, SEND_SCOPE } from '../../seagirt/server/gmail/api.mjs';
import { ROLES } from '../src/model/roles.js';
import { valueText } from '../server/ask/bimTools.mjs';

const SESSION = '66666666-6666-4666-8666-666666666666';
const CTX = { role: 'project-manager', assessment: { mode: 'scenario', asOf: '2026-12-12', period: '6w' } };

function harness({ askProvider = null, env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-rep54-'));
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: [] }), getReadyModels: () => [], readModelIndex: () => null, requireAps: () => {}, actor: () => 'tester',
    getAccProject: () => ({ projectId: 'b.proj', projectName: 'Project Intelligence POC' }), env, askProvider, logger: { info() {}, warn() {}, error() {} },
    modelStore: { list: () => [], elements: () => [], metadata: () => null, metadataState: () => [], startMetadata: () => {}, cancelMetadata: () => false } });
  async function call(method, path, { body, project = 'riverside-vtt', remote = '127.0.0.1', headers = {}, raw = false } = {}) {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, hdrs = {}; const parts = [];
    const res = { writeHead(code, h) { status = code; hdrs = h ?? {}; }, write(t) { parts.push(Buffer.from(t)); }, end(t) { if (t) parts.push(Buffer.from(t)); this.writableEnded = true; }, writableEnded: false };
    const req = { method, headers: { 'x-pi-project': project, 'x-pi-ask-session': SESSION, ...headers }, socket: { remoteAddress: remote }, url: url.pathname + url.search, on() {}, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (error) { return { status: error.status, error, json: { error: { code: error.code, message: error.message } } }; }
    const buf = Buffer.concat(parts);
    return { status, headers: hdrs, bytes: buf, json: raw || !/json/.test(hdrs['content-type'] ?? '') ? null : JSON.parse(buf.toString('utf8')) };
  }
  const generate = (template, extra = {}, opts = {}) => call('POST', '/intel/reports', { ...opts, body: { template, context: CTX, ...extra } });
  return { intel, call, generate, dir, cleanup: () => { intel.root.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('templates: one framework, every role covered, every section exists, words and roles pick a template', () => {
  assert.equal(TEMPLATES.length, 23);
  for (const t of TEMPLATES) for (const s of [...t.sections, ...t.optional]) assert.ok(SECTIONS[s] || s === 'changesSinceSnapshot', `${t.id}: unknown section ${s}`);
  for (const r of ROLES) assert.ok(TEMPLATES.some(t => t.roles[0] === r.id), `${r.id} has no primary template`);
  assert.equal(templateFromWords('prepare my weekly readiness report', 'project-manager'), 'weekly-readiness');
  assert.equal(templateFromWords('create a BIM quality report', 'bim-manager'), 'bim-quality');
  assert.equal(templateFromWords('generate the coordination meeting agenda', 'bim-coordinator'), 'coordination-agenda');
  assert.equal(defaultTemplateFor('document-controller'), 'document-review');
  assert.ok(templateById('weekly-readiness').formats.includes('docx'));
});

test('weekly readiness report: figures reconcile with the readiness engine; generating changes no readiness result', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const before0 = (await h.call('GET', '/intel/overview?mode=scenario&asOf=2026-12-12&period=6w')).json.summary;
    const before = { ...before0, total: before0.total ?? ['PASSES', 'AT_RISK', 'BLOCKED', 'INSUFFICIENT_EVIDENCE'].reduce((n, k) => n + (before0[k] ?? 0), 0) };
    const r = await h.generate('weekly-readiness');
    assert.equal(r.status, 201);
    const rep = r.json.report;
    const s = rep.sections.find(x => x.id === 'readinessSummary');
    const m = Object.fromEntries(s.metrics.map(x => [x.label, x.value]));
    assert.deepEqual([m['Assessed activities'], m.Passing, m['At risk'], m.Blocked, m['Insufficient evidence']], [before.total, before.PASSES, before.AT_RISK, before.BLOCKED, before.INSUFFICIENT_EVIDENCE]);
    assert.deepEqual([before.total, before.PASSES, before.AT_RISK, before.BLOCKED, before.INSUFFICIENT_EVIDENCE], [25, 13, 6, 4, 2], 'Riverside · VTT unchanged');
    assert.match(rep.executiveSummary.text, /25 activities .* 4 blocked, 6 at risk, 2 with insufficient evidence, 13 pass/);
    assert.equal(rep.mode, 'deterministic');
    assert.equal(rep.sections.find(x => x.id === 'criticalActivities').table.rows.length, 12);
    assert.ok(rep.actionRegister.every(a => /^RA-\d{3}$/.test(a.ref) && a.state && (a.responsibleBasis || /^Not established/.test(a.responsible))), 'no invented owners');
    assert.ok(rep.limitations.some(l => /17 of 72 ACC documents/.test(l) || /of \d+ ACC documents have searchable/.test(l)), 'document coverage disclosed with real figures');
    assert.ok(rep.project.demoData && rep.limitations.some(l => /simulated workflow or synthetic/.test(l)));
    assert.equal(rep.sections.find(x => x.id === 'changesSinceSnapshot').empty, NO_HISTORY, 'first capture: no comparable history, never zero change');
    const after = (await h.call('GET', '/intel/overview?mode=scenario&asOf=2026-12-12&period=6w')).json.summary;
    assert.deepEqual(after, before0);
  } finally { h.cleanup(); }
});

test('every template generates on Riverside · VTT without a failed section, deterministically', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    for (const t of TEMPLATES) {
      const r = await h.generate(t.id);
      assert.equal(r.status, 201, `${t.id}: ${r.json?.error?.message}`);
      const rep = r.json.report;
      assert.deepEqual(rep.sections.filter(s => s.kind === 'error').map(s => s.empty), [], `${t.id} has a failed section`);
      assert.ok(rep.executiveSummary.text.length > 10, `${t.id} has a summary`);
      assert.equal(rep.executiveSummary.mode, 'deterministic');
    }
    // regression (found by the Phase 5.4 evaluation): list tools without paging were silently empty in reports
    const wk = (await h.generate('weekly-readiness', { sections: ['readinessSummary', 'coordinationReviews'] })).json.report;
    assert.equal(wk.sections.find(s => s.id === 'coordinationReviews').table.rows.length, 6, 'the six unreviewed coordination findings affecting activities');
    const ag = (await h.generate('coordination-agenda')).json.report.sections.find(s => s.id === 'meetingAgenda');
    assert.ok(ag.table.rows.slice(0, 6).every(r => /^CL-04\d/.test(r.topic)), 'the agenda leads with the coordination findings');
    // a second generation of the same template produces the same figures
    const a = (await h.generate('bim-quality')).json.report, b = (await h.generate('bim-quality')).json.report;
    assert.deepEqual(a.sections.map(s => s.metrics), b.sections.map(s => s.metrics));
    assert.equal(a.executiveSummary.text, b.executiveSummary.text);
  } finally { h.cleanup(); }
});

test('revisions: immutable, scope changes re-collect, narrative edits are labelled and never change a figure', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const r1 = (await h.generate('weekly-readiness')).json.report;
    const r2 = (await h.call('POST', `/intel/reports/${r1.id}/revise`, { body: { change: { disciplines: ['Electrical', 'Mechanical'] }, context: CTX } })).json.report;
    assert.equal(r2.revision, 2); assert.match(r2.provenance.reason, /scope changed \(disciplines\)/);
    assert.equal(r2.sections.find(s => s.id === 'readinessSummary').metrics[0].value, 11, 'Electrical 7 + HVAC (mechanical) 4');
    const r3 = (await h.call('POST', `/intel/reports/${r1.id}/revise`, { body: { change: { addSections: ['coordinationReviews'], summaryLength: 'short' }, context: CTX } })).json.report;
    assert.ok(r3.scope.sections.includes('coordinationReviews'));
    assert.ok(!/Blocked: ACT/.test(r3.executiveSummary.text), 'short summary drops the itemised list');
    const r4 = (await h.call('POST', `/intel/reports/${r1.id}/revise`, { body: { change: { narrative: { executiveSummary: 'Electrical is the critical path. 999 items.' } }, context: CTX } })).json.report;
    assert.equal(r4.executiveSummary.mode, 'user-edited'); assert.ok(r4.executiveSummary.userEdited);
    assert.match(r4.executiveSummary.note, /not a verified system conclusion/);
    assert.deepEqual(r4.sections.find(s => s.id === 'readinessSummary').metrics, r3.sections.find(s => s.id === 'readinessSummary').metrics, 'figures unchanged');
    const old = (await h.call('GET', `/intel/reports/${r1.id}?revision=1`)).json.report;
    assert.equal(old.revision, 1); assert.equal(old.sections.find(s => s.id === 'readinessSummary').metrics[0].value, 25, 'revision 1 unchanged');
    assert.deepEqual(r4.revisions.map(x => x.revision), [1, 2, 3, 4]);
    const lib = (await h.call('GET', '/intel/reports')).json.reports;
    assert.equal(lib.find(x => x.id === r1.id).revision, 4);
    const bad = await h.call('POST', `/intel/reports/${r1.id}/revise`, { body: { change: { addSections: ['dropTables'] } } });
    assert.equal(bad.status, 400);
  } finally { h.cleanup(); }
});

test('readiness snapshots: deduplicated, never back-dated, comparable only with the same rules and scope; controlled two-date fixture', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/northgate/load', { project: 'northgate-test' });
    const ctxAt = asOf => ({ ...CTX, assessment: { ...CTX.assessment, asOf } });
    const c1 = await h.call('POST', '/intel/reports/snapshots', { project: 'northgate-test', body: { context: ctxAt('2026-12-01') } });
    assert.equal(c1.status, 201);
    const dup = await h.call('POST', '/intel/reports/snapshots', { project: 'northgate-test', body: { context: ctxAt('2026-12-01') } });
    assert.equal(dup.json.duplicate, true, 'an identical assessment is stored once');
    const none = (await h.call('GET', '/intel/reports/snapshots/compare', { project: 'northgate-test' })).json;
    assert.equal(none.available, false); assert.equal(none.message, NO_HISTORY);
    await new Promise(r => setTimeout(r, 5));
    const c2 = await h.call('POST', '/intel/reports/snapshots', { project: 'northgate-test', body: { context: ctxAt('2026-12-15') } });
    assert.equal(c2.status, 201);
    assert.ok(c2.json.snapshot.capturedAt > c1.json.snapshot.capturedAt, 'capture time is the wall clock');
    const cmp = (await h.call('GET', '/intel/reports/snapshots/compare', { project: 'northgate-test' })).json;
    assert.equal(cmp.available, true);
    assert.ok(cmp.differences.some(d => /Assessment date 2026-12-01 → 2026-12-15/.test(d)), 'the reason two assessments differ is stated');
    const t = cmp.transitions;
    assert.equal(typeof t.unchanged, 'number');
    assert.ok([t.newlyBlocked, t.newlyAtRisk, t.becameReady, t.enteredHorizon, t.leftHorizon].every(Array.isArray));
    // another scope is not compared with these
    await h.call('POST', '/intel/reports/snapshots', { project: 'northgate-test', body: { context: ctxAt('2026-12-15'), disciplines: ['Electrical'] } });
    const list = (await h.call('GET', '/intel/reports/snapshots', { project: 'northgate-test' })).json.snapshots;
    assert.equal(list.length, 3);
    // project isolation: Riverside sees none of them
    await h.call('POST', '/intel/fixtures/vtt/load');
    assert.equal((await h.call('GET', '/intel/reports/snapshots')).json.snapshots.length, 0);
  } finally { h.cleanup(); }
});

test('exports: PDF, Excel and Word are real files with the report content; downloads are checked per project and rights', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const rep = (await h.generate('weekly-readiness')).json.report;
    const ex = await h.call('POST', `/intel/reports/${rep.id}/export`, { body: { formats: ['pdf', 'xlsx', 'docx'] } });
    assert.equal(ex.status, 200); assert.equal(ex.json.files.length, 3);
    const get = async (fmt, opts = {}) => h.call('GET', `/intel/reports/files/${ex.json.files.find(f => f.format === fmt).fileId}`, { raw: true, ...opts });
    const pdf = await get('pdf');
    assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-'); assert.match(pdf.headers['content-disposition'], /^attachment; filename="Weekly_Construction_Readiness_Report_PIR-/);
    assert.ok((pdf.bytes.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length >= 3, 'several pages');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await get('xlsx')).bytes);
    const names = wb.worksheets.map(w => w.name);
    for (const n of ['Summary', 'Action Register', 'Evidence', 'Limitations', 'Report Metadata']) assert.ok(names.includes(n), `sheet ${n}`);
    const act = wb.worksheets.find(w => /^Activities requiring/.test(w.name));
    assert.equal(act.views[0].state, 'frozen');
    assert.equal(act.rowCount, 13, 'header + 12 activities: every row, not a page');
    const dateCol = act.getRow(1).values.indexOf('Planned start');
    assert.ok(act.getRow(2).getCell(dateCol).value instanceof Date, 'dates are dates');
    const zip = await JSZip.loadAsync((await get('docx')).bytes);
    const xml = await zip.file('word/document.xml').async('string');
    assert.ok(xml.includes('<w:tblHeader/>') && xml.includes('DEMONSTRATION DATA') && xml.includes('Executive summary'));
    // secure downloads
    assert.equal((await get('pdf', { project: 'northgate-test' })).status, 404, 'another project');
    assert.equal((await h.call('GET', '/intel/reports/files/..%2F..%2Fetc%2Fpasswd')).status, 404, 'no path in the request');
    assert.equal((await h.call('GET', '/intel/reports/files/F-000000000000000000000000')).status, 404);
    // a report generated with configuration rights is not served to a session without them
    assert.equal((await get('pdf', { remote: '10.0.0.9' })).status, 403);
    assert.equal((await h.call('GET', `/intel/reports/${rep.id}`, { remote: '10.0.0.9' })).status, 403);
    // a stored file that no longer matches its checksum is refused
    const f = ex.json.files.find(x => x.format === 'pdf');
    const path = (function find(d) { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) { const r = find(p); if (r) return r; } else if (e.startsWith(f.fileId)) return p; } return null; })(join(h.dir, 'reports'));
    writeFileSync(path, Buffer.from('%PDF-tampered'));
    assert.equal((await get('pdf')).status, 409);
  } finally { h.cleanup(); }
});

test('Excel formula injection: project text never becomes a formula; numbers, dates and empty values keep their types', async () => {
  assert.deepEqual(safeCell(null), { value: null });
  assert.deepEqual(safeCell(''), { value: null });
  assert.deepEqual(safeCell(12), { value: 12 });
  assert.ok(safeCell('2026-12-15', 'date').value instanceof Date);
  for (const evil of ['=HYPERLINK("http://x","click")', '+cmd|"/c calc"!A1', '-2+3', '@SUM(A1:A9)', '\t=1']) assert.equal(safeCell(evil).quote, true, evil);
  assert.equal(safeCell('Normal text').quote, false);
  const report = { id: 'PIR-20261208-aaaaaaaa', revision: 1, title: 'T', generatedAt: '2026-12-08T10:00:00Z', templateVersion: 'x', project: { id: 'p', name: 'P', demoData: false, accSource: 'none' }, assessment: { date: '2026-12-12', horizon: null }, scope: { includeEvidence: true, disciplines: [], storey: null, recordIds: [], sections: ['s'], audience: 'project team' }, snapshot: null, comparison: null,
    generatedBy: { role: 'project-manager', note: 'n' }, executiveSummary: { text: '=1+1', note: 'n' }, provenance: { operatingMode: 'deterministic', filters: {}, dataFreshness: { accInventoryRetrievedAt: null, models: [] }, reason: 'generated', tools: [] },
    sections: [{ id: 's', title: 'Rows', metrics: [], table: { columns: [{ key: 'a', label: 'A' }, { key: 'n', label: 'N', type: 'number' }], rows: [{ a: '=WEBSERVICE("http://evil")', n: 5 }, { a: 'ok', n: null }], total: 2 } }], actionRegister: [], evidence: [], limitations: [], model: [] };
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await renderXlsx(report));
  const ws = wb.getWorksheet('Rows');
  const c = ws.getCell('A2');
  assert.equal(typeof c.value, 'string'); assert.equal(c.numFmt, '@', 'risky text is Text-formatted'); assert.equal(ws.getCell('B2').value, 5); assert.equal(ws.getCell('B3').value, null);
  assert.notEqual(ws.getCell('A3').numFmt, '@', 'ordinary text is not');
  const sum = wb.getWorksheet('Summary'); let summaryRow = null; sum.eachRow((row, n) => { if (row.getCell(1).value === 'Executive summary') summaryRow = n; });
  assert.equal(sum.getCell(summaryRow, 2).value, '=1+1'); assert.equal(sum.getCell(summaryRow, 2).numFmt, '@', 'a narrative that looks like a formula stays text');
  const zx = await JSZip.loadAsync(await renderXlsx(report));
  const styles = await zx.file('xl/styles.xml').async('string');
  assert.ok(/<xf[^>]*numFmtId="49"[^>]*quotePrefix="1"/.test(styles), 'the Text style carries quotePrefix');
  const sheetXml = Object.keys(zx.files).filter(n => /worksheets\/sheet\d+\.xml$/.test(n));
  for (const n of sheetXml) assert.ok(!/<f>/.test(await zx.file(n).async('string')), `${n}: no formula cells`);
  // Word escapes markup; PDF text is sanitised for its font
  const docx = await JSZip.loadAsync(await renderDocx({ ...report, title: '<script>alert(1)</script>' }));
  assert.ok(!(await docx.file('word/document.xml').async('string')).includes('<script>'));
  assert.equal(pdfText('a→b “q” — ok'), 'a->b "q" — ok', 'characters the PDF font lacks are replaced; the em dash exists in it');
  assert.equal((await renderPdf(report)).subarray(0, 5).toString(), '%PDF-');
});

test('communication drafts: documented recipients only, real attachments, .eml export, sent drafts are not edited', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const rec = (await h.call('POST', '/intel/comms', { body: { type: 'information', recordId: 'DEL-025', activityId: 'ACT-105' } })).json.draft;
    assert.match(rec.id, /^PIC-\d{8}-[0-9a-f]{8}$/);
    assert.equal(rec.to, '', 'a simulated contact is never filled in as an address');
    assert.match(rec.recipientNote, /^Proposed from project documents: Electrical BIM lead(: Demo contact \d+ \(simulated contact\)| \(no person documented\))\. Check before sending\.$/);
    assert.ok(!/Simulated contacts: the people and addresses/.test(JSON.stringify(rec)), 'the long notices are gone');
    assert.equal(rec.illustrative, true); assert.equal(rec.sendState, 'DRAFT');
    const rep = (await h.generate('weekly-readiness')).json.report;
    const dist = (await h.call('POST', '/intel/comms', { body: { type: 'report_distribution', reportId: rep.id } })).json.draft;
    assert.equal(dist.attachments.length, 3, 'the template formats are exported and attached');
    assert.match(dist.body, /Please find attached the Weekly Construction Readiness Report/);
    const coord = (await h.call('POST', '/intel/comms', { body: { type: 'report_distribution', reportId: rep.id, toRole: 'bim-coordinator' } })).json.draft;
    assert.match(coord.recipientNote, /BIM coordinator/i);
    const esc = (await h.call('POST', '/intel/comms', { body: { type: 'management_escalation', reportId: rep.id } })).json.draft;
    assert.match(esc.body, /Blocked activities needing a decision:\n- ACT-125/);
    assert.match(esc.body, /No delay or cost impact is calculated/);
    // edits: header injection stripped, attachments only of this report
    const put = (id, body) => h.call('PUT', `/intel/comms/${id}`, { body });
    assert.equal((await put(dist.id, { attachments: ['F-000000000000000000000000'] })).status, 400);
    const ed = (await put(dist.id, { to: 'a@example.org', subject: 'Weekly\r\nBcc: x@evil.com' })).json.draft;
    assert.equal(ed.subject, 'Weekly Bcc: x@evil.com'); assert.ok(ed.userEdited);
    const eml = await h.call('GET', `/intel/comms/${dist.id}/eml`, { raw: true });
    const text = eml.bytes.toString('latin1');
    assert.equal(eml.headers['content-type'], 'message/rfc822');
    assert.match(text, /^X-Unsent: 1/m); assert.match(text, /^To: a@example\.org/m); assert.ok(!/^Bcc:/m.test(text));
    assert.equal((text.match(/Content-Disposition: attachment/g) ?? []).length, 3);
    // isolation
    assert.equal((await h.call('GET', `/intel/comms/${dist.id}`, { project: 'northgate-test' })).status, 404);
    // a sent draft is locked; a copy is a new draft
    const access = h.intel.reportGmailAccess;
    const req = { headers: { 'x-pi-project': 'riverside-vtt' }, socket: { remoteAddress: '127.0.0.1' }, url: '/api/gmail/send' };
    await access.recordSend(req, dist.id, dist.id, { state: 'SENT', attemptId: 'a1', sent: { messageId: 'm1', to: ['a@example.org'] } });
    assert.equal((await put(dist.id, { body: 'changed' })).status, 409);
    const cp = (await h.call('POST', `/intel/comms/${dist.id}/copy`)).json.draft;
    assert.equal(cp.sendState, 'DRAFT'); assert.equal(cp.copiedFrom, dist.id);
    assert.equal((await h.call('POST', '/intel/comms', { body: { type: 'send_now', reportId: rep.id } })).status, 400);
  } finally { h.cleanup(); }
});

// ---- Gmail: the shared Seagirt integration sends a PI draft only after the user's confirmation request; fakes only.
function fakeGoogle() {
  const sent = [];
  const oauth = () => { const c = { credentials: {}, async generateCodeVerifierAsync() { return { codeVerifier: 'v'.repeat(43), codeChallenge: 'c' }; }, generateAuthUrl: o => `https://accounts.google.com/o?state=${o.state}`,
    async getToken() { return { tokens: { access_token: 'at', refresh_token: 'rt', expiry_date: Date.now() + 3600e3, scope: `${SEND_SCOPE} openid email`, id_token: 'i' } }; }, async verifyIdToken() { return { getPayload: () => ({ email: 'me@example.com' }) }; },
    setCredentials(x) { c.credentials = { ...x }; }, on() {}, async getAccessToken() { return { token: 'at' }; }, async revokeToken() {} }; return c; };
  const gmail = () => ({ users: { messages: { async send({ requestBody }) { sent.push(requestBody.raw); return { data: { id: `msg-${sent.length}`, threadId: 't' } }; } } } });
  return { google: { oauth, gmail }, sent };
}
test('Gmail: PI drafts go through the shared integration; confirmation fields, demo acknowledgement, idempotency, Seagirt ids untouched', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const rep = (await h.generate('weekly-readiness')).json.report;
    const d = (await h.call('POST', '/intel/comms', { body: { type: 'report_distribution', reportId: rep.id } })).json.draft;
    await h.call('PUT', `/intel/comms/${d.id}`, { body: { to: 'team@example.org' } });
    const seagirtCalls = [];
    const seagirt = { async sendContext(...a) { seagirtCalls.push(a[2]); throw Object.assign(new Error('not found'), { code: 'REPORT_NOT_FOUND', status: 404 }); }, async recordSend() {} };
    assert.ok(isPiDraft(d.id) && !isPiDraft('rep-123'));
    const g = fakeGoogle();
    const api = createGmailApi({ env: { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 's', GOOGLE_REDIRECT_URI: 'http://localhost/api/gmail/auth/callback' }, google: g.google, reports: composeReportAccess(seagirt, () => h.intel.reportGmailAccess), dataDir: mkdtempSync(join(tmpdir(), 'pi-gm-')), logger: { info() {}, warn() {}, error() {} } });
    const call = async (method, path, { body = null, cookie = null } = {}) => {
      const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
      Object.assign(req, { method, url: path, headers: { 'x-pi-project': 'riverside-vtt', ...(cookie ? { cookie } : {}) }, socket: { remoteAddress: '127.0.0.1' } });
      let status, headers; const parts = [];
      await api.handle(req, { writeHead(s, hd) { status = s; headers = hd ?? {}; }, write(c) { parts.push(Buffer.from(c)); }, end(b) { if (b) parts.push(Buffer.from(b)); } });
      const text = Buffer.concat(parts).toString();
      return { status, headers, json: /json/.test(headers['content-type'] ?? '') ? JSON.parse(text) : null };
    };
    const login = await call('GET', '/api/gmail/auth/login');
    const cookie = login.headers['set-cookie'].split(';')[0];
    await call('GET', `/api/gmail/auth/callback?state=${new URL(login.headers.location).searchParams.get('state')}&code=ok`, { cookie });
    const key = 'pi-test-key-000000001';
    const noAck = await call('POST', '/api/gmail/send', { cookie, body: { reportId: d.id, idempotencyKey: key } });
    assert.equal(noAck.json.error.code, 'ILLUSTRATIVE_NOT_ACKNOWLEDGED', 'demo data needs the explicit acknowledgement');
    assert.equal(g.sent.length, 0);
    const ok = await call('POST', '/api/gmail/send', { cookie, body: { reportId: d.id, idempotencyKey: key, acknowledgeIllustrative: true } });
    assert.equal(ok.json.status, 'SENT'); assert.deepEqual(ok.json.to, ['team@example.org']); assert.equal(ok.json.attachmentCount, 3);
    const raw = Buffer.from(g.sent[0], 'base64url').toString('latin1');
    assert.match(raw, /^Subject: =\?UTF-8\?Q\?Report_distribution=3A_Weekly_Constructi/m);
    assert.equal((raw.match(/Content-Disposition: attachment/g) ?? []).length, 3);
    const again = await call('POST', '/api/gmail/send', { cookie, body: { reportId: d.id, idempotencyKey: key, acknowledgeIllustrative: true } });
    assert.equal(again.json.reused, true); assert.equal(g.sent.length, 1, 'the same confirmation never sends twice');
    const after = (await h.call('GET', `/intel/comms/${d.id}`)).json.draft;
    assert.equal(after.sendState, 'SENT'); assert.equal(after.sends.at(-1).messageId, 'msg-1');
    const twice = await call('POST', '/api/gmail/send', { cookie, body: { reportId: d.id, idempotencyKey: 'pi-test-key-000000002', acknowledgeIllustrative: true } });
    assert.equal(twice.json.error.code, 'ALREADY_SENT');
    // a Seagirt report id still goes to Seagirt
    await call('POST', '/api/gmail/send', { cookie, body: { reportId: 'rep-1', fileName: 'x.pdf', idempotencyKey: 'pi-test-key-000000003' } });
    assert.deepEqual(seagirtCalls, ['rep-1']);
  } finally { h.cleanup(); }
});

test('Ask the Twin report tools and direct mode: generate, revise, export, draft; "send it" stays a draft', async () => {
  const h = harness({ env: { PI_ASK_MODE: 'direct' } });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const conv = (await h.call('POST', '/intel/ask/conversation/new')).json.conversation.id;
    const ask = async q => (await h.call('POST', '/intel/ask', { body: { question: q, conversationId: conv, context: { ...CTX, screen: { section: 'workspace' } } } })).json.answer;
    let a = await ask('Prepare my weekly readiness report');
    assert.equal(a.mode, 'direct'); assert.match(a.headline, /Weekly Construction Readiness Report generated \(revision 1\)/);
    const card = a.components.find(c => c.type === 'report_card');
    assert.ok(card && card.revision === 1);
    a = await ask('Include only electrical and mechanical'); assert.match(a.headline, /Revision 2/); assert.match(a.summary, /11 activities/);
    a = await ask('Add coordination reviews'); assert.match(a.headline, /Revision 3/);
    a = await ask('Make the summary shorter'); assert.match(a.headline, /Revision 4/);
    a = await ask('Export it as PDF and Excel'); assert.match(a.headline, /Exported: PDF, XLSX/); assert.ok(a.actions.every(x => x.type === 'download' && /\/intel\/reports\/files\/F-[0-9a-f]{24}\?project=riverside-vtt$/.test(x.url)));
    a = await ask('Draft an email to the coordinator with this report'); assert.match(a.headline, /drafted \(not sent\)/); assert.ok(a.components.some(c => c.type === 'comm_draft' && c.attachments.length === 2));
    a = await ask('Send it'); assert.match(a.headline, /Draft prepared: not sent/); assert.match(a.summary, /does not send email/);
    a = await ask('What changed since the previous assessment?'); assert.match(a.headline, /No comparable previous assessment is available|Since /);
    // intent parsing
    assert.equal(reportIntentOf('prepare my weekly report', false), 'report_generate');
    assert.equal(reportIntentOf('export it as pdf', false), null, 'no active report: not a report export');
    assert.deepEqual(parseReportChange('include only electrical and mechanical'), { disciplines: ['Electrical', 'Mechanical'] });
    assert.deepEqual(parseReportChange('remove the evidence appendix'), { include_evidence: false });
    assert.deepEqual(parseReportChange('make it suitable for management'), { audience: 'management' });
  } finally { h.cleanup(); }
});

test('AI narrative: off by default; with a mocked provider it is used only when every number is a report fact', async () => {
  const mk = text => ({ name: 'mock', model: 'mock-model', calls: 0, async complete() { this.calls += 1; return { content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 10 } }; } });
  const off = mk('25 activities were assessed.');
  let h = harness({ askProvider: off });
  try { await h.call('POST', '/intel/fixtures/vtt/load'); const r = (await h.generate('weekly-readiness')).json.report; assert.equal(r.mode, 'deterministic'); assert.equal(off.calls, 0, 'PI_REPORT_AI not set: no model call'); } finally { h.cleanup(); }
  const good = mk('Of 25 assessed activities, 4 are blocked and 6 at risk.');
  h = harness({ askProvider: good, env: { PI_REPORT_AI: 'on' } });
  try { await h.call('POST', '/intel/fixtures/vtt/load'); const r = (await h.generate('weekly-readiness')).json.report; assert.equal(r.mode, 'ai-assisted'); assert.equal(r.executiveSummary.model, 'mock-model'); assert.match(r.executiveSummary.note, /checked against them/); } finally { h.cleanup(); }
  const bad = mk('Of 25 assessed activities, 9 are blocked and the delay is 14 days.');
  h = harness({ askProvider: bad, env: { PI_REPORT_AI: 'on' } });
  try { await h.call('POST', '/intel/fixtures/vtt/load'); const r = (await h.generate('weekly-readiness')).json.report; assert.equal(r.mode, 'deterministic'); assert.match(r.executiveSummary.note, /AI summary was rejected/); } finally { h.cleanup(); }
  const down = { name: 'down', async complete() { throw new Error('credit balance is too low'); } };
  h = harness({ askProvider: down, env: { PI_REPORT_AI: 'on' } });
  try { await h.call('POST', '/intel/fixtures/vtt/load'); const r = (await h.generate('weekly-readiness')).json.report; assert.equal(r.mode, 'deterministic'); assert.match(r.executiveSummary.note, /AI unavailable/); } finally { h.cleanup(); }
});

test('compared equipment values are text with their unit, never an object (regression found by the Phase 5.4 evaluation)', () => {
  assert.equal(valueText({ raw: 6.4, unit: 'kW', state: 'value' }), '6.4 kW');
  assert.equal(valueText({ raw: 'Northwind Air', unit: null }), 'Northwind Air');
  assert.equal(valueText({ state: 'empty' }), '(empty)');
  assert.equal(valueText(null), '');
  assert.equal(valueText('as text'), 'as text');
});
