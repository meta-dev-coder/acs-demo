/**
 * Report → Excel (exceljs). Only the relevant sheets: Summary, one sheet per table section (every collected row, not a
 * page), Action Register, Evidence, Limitations, Report Metadata. Frozen headers, auto-filters, widths, real numbers
 * and dates, missing values left empty, status columns with text (and a fill), units in the header.
 *
 * Formula injection: project text is untrusted. Every text cell is written as a string cell (never a formula); text
 * starting with = + - @ or a control character additionally gets the Text number format ("@") and its cell style is
 * marked quotePrefix="1" in the stylesheet (ExcelJS cannot write that attribute, so the saved file is patched), so the
 * value stays text even when someone edits the cell.
 */
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

const STATUS_FILL = { BLOCKED: 'FFFDE3E1', AT_RISK: 'FFFEF0C7', INSUFFICIENT_EVIDENCE: 'FFF2F4F7', PASSES: 'FFDCFAE6' };
const RISKY = /^[=+\-@\t\r]/;
const sheetName = (s, used) => { let n = String(s).replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28) || 'Sheet'; let k = n, i = 2; while (used.has(k.toLowerCase())) k = `${n.slice(0, 25)} ${i++}`; used.add(k.toLowerCase()); return k; };
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** A cell value that is safe and typed: numbers stay numbers, ISO dates become dates, null stays empty. */
export function safeCell(v, type) {
  if (v === null || v === undefined || v === '') return { value: null };
  if (typeof v === 'number' && Number.isFinite(v)) return { value: v };
  if (type === 'date' && isDate(v)) return { value: new Date(`${v}T00:00:00Z`), numFmt: 'yyyy-mm-dd' };
  if (type === 'number' && typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return { value: Number(v) };
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return { value: s.slice(0, 32000), quote: RISKY.test(s) };
}

export async function renderXlsx(report) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SuperDNA Project Intelligence'; wb.created = new Date(report.generatedAt); wb.title = report.title; wb.subject = `${report.project.name} · ${report.id} r${report.revision}`;
  const used = new Set();
  const put = (cell, v, type) => { const s = safeCell(v, type); cell.value = s.value; if (s.numFmt) cell.numFmt = s.numFmt; if (s.quote) cell.numFmt = '@'; };
  function sheet(title, columns, rows, { note = null, statusKey = '_status' } = {}) {
    const ws = wb.addWorksheet(sheetName(title, used), { views: [{ state: 'frozen', ySplit: note ? 2 : 1 }] });
    let r0 = 1;
    if (note) { ws.getCell(1, 1).value = note; ws.getCell(1, 1).font = { italic: true, color: { argb: 'FF667085' } }; r0 = 2; }
    const hdr = ws.getRow(r0);
    columns.forEach((c, i) => { const cell = hdr.getCell(i + 1); cell.value = `${c.label}${c.unit ? ` (${c.unit})` : ''}`; cell.font = { bold: true }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAECF0' } }; cell.alignment = { vertical: 'top', wrapText: true }; });
    rows.forEach((row, ri) => {
      const xr = ws.getRow(r0 + 1 + ri);
      columns.forEach((c, i) => { const cell = xr.getCell(i + 1); put(cell, row[c.key], c.type); if (c.type === 'status' && row[statusKey] && STATUS_FILL[row[statusKey]]) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_FILL[row[statusKey]] } }; cell.alignment = { vertical: 'top', wrapText: String(cell.value ?? '').length > 40 }; });
    });
    ws.autoFilter = { from: { row: r0, column: 1 }, to: { row: r0 + Math.max(rows.length, 1), column: columns.length } };
    columns.forEach((c, i) => { const len = Math.max(String(c.label).length, ...rows.slice(0, 300).map(r => String(r[c.key] ?? '').length)); ws.getColumn(i + 1).width = Math.min(60, Math.max(c.type === 'date' ? 12 : 8, len + 2)); });
    return ws;
  }

  // Summary
  const sum = wb.addWorksheet(sheetName('Summary', used));
  const lines = [['Report', report.title], ['Project', report.project.name], ['Report id', `${report.id} (revision ${report.revision})`], ['Assessment date', report.assessment.date], ['Horizon', report.assessment.horizon], ['Generated', report.generatedAt], ['Operating mode', report.provenance.operatingMode],
    ...(report.project.demoData ? [['Demonstration data', 'This project contains simulated workflow and/or synthetic records: figures describe a demonstration dataset.']] : []), [], ['Executive summary', report.executiveSummary.text], ['Summary source', report.executiveSummary.note], []];
  for (const s of report.sections) for (const m of s.metrics ?? []) lines.push([`${s.title}: ${m.label}`, m.value]);
  lines.forEach((l, i) => { const row = sum.getRow(i + 1); if (!l.length) return; row.getCell(1).value = l[0]; row.getCell(1).font = { bold: true }; put(row.getCell(2), l[1], typeof l[1] === 'number' ? 'number' : 'text'); row.getCell(2).alignment = { wrapText: true, vertical: 'top' }; });
  sum.getColumn(1).width = 42; sum.getColumn(2).width = 110;

  // one sheet per table
  for (const s of report.sections) {
    if (s.table?.rows) sheet(s.title, s.table.columns, s.table.rows, { note: s.table.truncated ? `${s.table.rows.length} of ${s.table.total} rows (export limit reached)` : s.empty ?? null });
    else if (s.empty) sheet(s.title, [{ key: 'note', label: 'Note' }], [{ note: s.empty }]);
    if (s.table2?.rows?.length) sheet(s.table2.title ?? `${s.title} (2)`, s.table2.columns, s.table2.rows);
    if (s.chart?.bars?.length && !s.table) sheet(`${s.title} chart data`, [{ key: 'label', label: 'Category' }, { key: 'value', label: s.chart.unit ?? 'Value', type: 'number' }], s.chart.bars.map(b => ({ label: b.label, value: b.value ?? (b.stack ?? []).reduce((n, x) => n + x.value, 0) })));
  }
  if (report.actionRegister?.length) sheet('Action Register', [{ key: 'ref', label: 'Ref', type: 'id' }, { key: 'record', label: 'Record', type: 'id' }, { key: 'problem', label: 'Problem' }, { key: 'action', label: 'Required next action' }, { key: 'responsible', label: 'Responsible (documented)' }, { key: 'responsibleBasis', label: 'Responsibility basis' }, { key: 'requiredDate', label: 'Required date', type: 'date' }, { key: 'requiredDateBasis', label: 'Date basis' }, { key: 'priority', label: 'Priority' }, { key: 'state', label: 'Action type' }, { key: 'validation', label: 'Validation' }, { key: 'section', label: 'From section' }],
    report.actionRegister, { note: 'A communication and planning artifact, not an authoritative task register: nothing here assigns work.' });
  if (report.model?.length) sheet('Model Snapshots', [{ key: 'caption', label: 'Caption' }, { key: 'model', label: 'Model' }, { key: 'version', label: 'Version' }, { key: 'record', label: 'Record' }, { key: 'status', label: 'Status' }, { key: 'elements', label: 'Element GlobalIds' }, { key: 'capturedAt', label: 'Captured' }], report.model.map(m => ({ ...m, elements: (m.elements ?? []).join(' ') })));
  if (report.scope.includeEvidence !== false) sheet('Evidence', [{ key: 'ref', label: 'Ref' }, { key: 'type', label: 'Evidence type' }, { key: 'source', label: 'Source' }, { key: 'version', label: 'Version' }, { key: 'location', label: 'Location' }, { key: 'record', label: 'Record', type: 'id' }], report.evidence);
  sheet('Limitations', [{ key: 'text', label: 'Limitation' }], report.limitations.map(text => ({ text })));
  const meta = [['Report id', report.id], ['Revision', report.revision], ['Template', report.templateVersion], ['Project', `${report.project.name} (${report.project.id})`], ['ACC source', report.project.accSource], ['Generated at', report.generatedAt], ['Generated by', `${report.generatedBy.role} perspective — ${report.generatedBy.note}`],
    ['Assessment date', report.assessment.date], ['Horizon', report.assessment.horizon], ['Filters', JSON.stringify(report.provenance.filters)], ['ACC data read', report.provenance.dataFreshness.accInventoryRetrievedAt], ['Model versions', report.provenance.dataFreshness.models.join(', ')], ['Operating mode', report.provenance.operatingMode], ['Readiness snapshot', report.snapshot ? `${report.snapshot.id} (${report.snapshot.duplicate ? 'existing identical assessment' : 'captured'} ${report.snapshot.capturedAt})` : 'none'],
    ['Revision reason', report.provenance.reason], ['Lookups', report.provenance.tools.join(', ')]];
  sheet('Report Metadata', [{ key: 'k', label: 'Item' }, { key: 'v', label: 'Value' }], meta.map(([k, v]) => ({ k, v })));
  return markTextCells(Buffer.from(await wb.xlsx.writeBuffer()));
}

/** Every cell style with the Text format (numFmtId 49, used only for risky text) gets quotePrefix="1". */
export async function markTextCells(buf) {
  const zip = await JSZip.loadAsync(buf);
  const f = zip.file('xl/styles.xml');
  if (!f) return buf;
  const xml = await f.async('string');
  const out = xml.replace(/<cellXfs\b[\s\S]*?<\/cellXfs>/, block => block.replace(/<xf\b([^>]*?)(\/?)>/g, (m, attrs, close) => (/numFmtId="49"/.test(attrs) && !/quotePrefix=/.test(attrs) ? `<xf${attrs} quotePrefix="1"${close}>` : m)));
  if (out === xml) return buf;
  zip.file('xl/styles.xml', out);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
