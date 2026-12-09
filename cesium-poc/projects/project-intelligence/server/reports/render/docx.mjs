/**
 * Report → Word (.docx, Office Open XML written with jszip, already a dependency; no Word library is installed).
 * The same report object: title, project details, editable narrative paragraphs, section tables (header row repeated
 * on each page), chart data as tables (no chart images: there is no server-side chart rasteriser), model snapshot
 * images with captions, action register, evidence and limitations. Valid WordprocessingML that Word, LibreOffice and
 * Google Docs open and edit.
 */
import JSZip from 'jszip';

const esc = v => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const run = (text, { bold = false, size = null, color = null, italic = false } = {}) => `<w:r><w:rPr>${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}${size ? `<w:sz w:val="${size}"/>` : ''}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
const p = (text, o = {}) => `<w:p>${o.style ? `<w:pPr><w:pStyle w:val="${o.style}"/></w:pPr>` : ''}${String(text ?? '').split('\n').map((line, i) => `${i ? '<w:r><w:br/></w:r>' : ''}${run(line, o)}`).join('')}</w:p>`;
const STATUS = { BLOCKED: 'B42318', AT_RISK: 'B54708', INSUFFICIENT_EVIDENCE: '475467', PASSES: '067647' };

function table(columns, rows, { max = 1500 } = {}) {
  const cols = columns.slice(0, 8);
  const cell = (text, { header = false, color = null } = {}) => `<w:tc><w:tcPr>${header ? '<w:shd w:val="clear" w:color="auto" w:fill="EAECF0"/>' : ''}</w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${run(text, { bold: header, size: 16, color })}</w:p></w:tc>`;
  const head = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${cols.map(c => cell(`${c.label}${c.unit ? ` (${c.unit})` : ''}`, { header: true })).join('')}</w:tr>`;
  const body = rows.slice(0, max).map(r => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cols.map(c => cell(r[c.key] === null || r[c.key] === undefined || r[c.key] === '' ? '—' : `${r[c.key]}${c.unit ? ` ${c.unit}` : ''}`, { color: c.type === 'status' && STATUS[r._status] ? STATUS[r._status] : null })).join('')}</w:tr>`).join('');
  return `<w:tbl><w:tblPr><w:tblStyle w:val="PITable"/><w:tblW w:w="5000" w:type="pct"/><w:tblLayout w:type="autofit"/></w:tblPr><w:tblGrid>${cols.map(() => '<w:gridCol/>').join('')}</w:tblGrid>${head}${body}</w:tbl>${rows.length > max || columns.length > 8 ? p(`${Math.min(rows.length, max)} of ${rows.length} rows${columns.length > 8 ? `, ${cols.length} of ${columns.length} columns` : ''} shown; the Excel export holds everything.`, { italic: true, size: 16, color: '667085' }) : ''}<w:p/>`;
}
const image = (rid, n, name, cx = 5900000, cy = 3300000) => `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="${esc(name)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="${esc(name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;

export async function renderDocx(report) {
  const zip = new JSZip();
  const rels = [];
  const body = [];
  body.push(p('SuperDNA Project Intelligence', { size: 18, color: '667085' }), p(report.title, { style: 'Title' }), p(`${report.project.name} · ${report.id} revision ${report.revision}`, { size: 18 }),
    p(`Assessment date ${report.assessment.date ?? 'current'}${report.assessment.horizon ? ` · horizon ${report.assessment.horizon}` : ''} · generated ${report.generatedAt.slice(0, 16).replace('T', ' ')} UTC · ${report.provenance.operatingMode}`, { size: 16, color: '667085' }));
  if (report.project.demoData) body.push(p('DEMONSTRATION DATA: this project contains simulated workflow and/or synthetic records; figures describe a demonstration dataset, not real project events.', { bold: true, size: 18, color: '8A4B00' }));
  body.push(p('Executive summary', { style: 'Heading1' }), p(report.executiveSummary.text), p(report.executiveSummary.note, { italic: true, size: 16, color: '667085' }));
  let img = 0;
  for (const s of report.sections) {
    body.push(p(s.title, { style: 'Heading1' }));
    if (s.narrative?.text) body.push(p(s.narrative.text), ...(s.narrative.userEdited ? [p('User-edited narrative (not a verified system conclusion).', { italic: true, size: 16, color: '667085' })] : []));
    if (s.empty) { body.push(p(s.empty, { color: '667085' })); continue; }
    if (s.metrics?.length) body.push(table([{ key: 'label', label: 'Measure' }, { key: 'value', label: 'Value' }], s.metrics));
    if (s.chart?.bars?.length && !s.table) body.push(p(`${s.chart.title} (chart data)`, { style: 'Heading2' }), table([{ key: 'label', label: 'Category' }, { key: 'value', label: s.chart.unit ?? 'Value' }], s.chart.bars.map(b => ({ label: b.label, value: b.value ?? (b.stack ?? []).map(x => `${x.label ?? x.key}: ${x.value}`).join(', ') }))));
    for (const it of s.items ?? []) body.push(p(`• ${typeof it === 'string' ? it : JSON.stringify(it)}`));
    if (s.table?.rows?.length) body.push(table(s.table.columns, s.table.rows));
    if (s.table2?.rows?.length) body.push(p(s.table2.title ?? '', { style: 'Heading2' }), table(s.table2.columns, s.table2.rows));
    for (const l of s.limitations ?? []) body.push(p(`Note: ${l}`, { italic: true, size: 16, color: '667085' }));
  }
  if (report.model?.length) {
    body.push(p('Model snapshots', { style: 'Heading1' }));
    for (const m of report.model) {
      if (!m.png) { body.push(p(`Snapshot not available: ${m.caption}`, { italic: true })); continue; }
      img += 1; const rid = `rIdImg${img}`;
      zip.file(`word/media/snapshot${img}.png`, m.png);
      rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/snapshot${img}.png"/>`);
      body.push(image(rid, img, m.caption), p(m.caption, { bold: true, size: 16 }), p(`${m.model ?? ''} V${m.version ?? '?'} · ${m.elements?.length ?? 0} element(s) · status: ${m.status ?? 'as recorded'} · captured ${String(m.capturedAt ?? '').slice(0, 16).replace('T', ' ')} UTC`, { size: 16, color: '667085' }));
    }
  }
  if (report.actionRegister?.length) body.push(p('Action register (proposed; not a task register)', { style: 'Heading1' }), p('Recommended and proposed actions from the project records and engines. Owners and dates appear only where documented.', { italic: true, size: 16 }), table([{ key: 'ref', label: 'Ref' }, { key: 'record', label: 'Record' }, { key: 'problem', label: 'Problem' }, { key: 'action', label: 'Next action' }, { key: 'responsible', label: 'Responsible (documented)' }, { key: 'requiredDate', label: 'Required date' }, { key: 'state', label: 'Type' }], report.actionRegister));
  body.push(p('Limitations', { style: 'Heading1' }), ...report.limitations.map(l => p(`• ${l}`)));
  if (report.scope.includeEvidence !== false) body.push(p('Evidence appendix', { style: 'Heading1' }), table([{ key: 'ref', label: 'Ref' }, { key: 'type', label: 'Type' }, { key: 'source', label: 'Source' }, { key: 'location', label: 'Location' }, { key: 'record', label: 'Record' }], report.evidence, { max: 400 }));

  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>');
  zip.file('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(report.title)}</dc:title><dc:creator>SuperDNA Project Intelligence</dc:creator><dc:subject>${esc(`${report.project.name} · ${report.id} r${report.revision}`)}</dc:subject><dcterms:created xsi:type="dcterms:W3CDTF">${esc(report.generatedAt)}</dcterms:created></cp:coreProperties>`);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels.join('')}</Relationships>`);
  zip.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="20"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:color w:val="0B192D"/><w:sz w:val="40"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="0B192D"/><w:sz w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style><w:style w:type="table" w:styleId="PITable"><w:name w:val="PI Table"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="D0D5DD"/><w:bottom w:val="single" w:sz="4" w:color="D0D5DD"/><w:insideH w:val="single" w:sz="4" w:color="D0D5DD"/><w:insideV w:val="single" w:sz="4" w:color="EAECF0"/></w:tblBorders><w:tblCellMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="900" w:bottom="1000" w:left="900" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
