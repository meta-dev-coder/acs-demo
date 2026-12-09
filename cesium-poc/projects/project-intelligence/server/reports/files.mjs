/**
 * Report files: render a report revision to PDF / Excel / Word, store the bytes under the project's report folder,
 * record them (sha256, size) and serve them back only to the project and rights they belong to.
 *
 *   .data/project-intelligence/reports/<projectId>/<reportId>/r<revision>/<fileId>.<ext>
 *
 * File ids are random (F-<24 hex>); a download is looked up by id in THIS project's table, never by a path from the
 * request. Model snapshot images (PNG) uploaded from the viewer are stored the same way (format "png").
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderPdf } from './render/pdf.mjs';
import { renderXlsx } from './render/xlsx.mjs';
import { renderDocx } from './render/docx.mjs';
import { ReportError } from './engine.mjs';

export const FORMATS = {
  pdf: { ext: 'pdf', mime: 'application/pdf', render: renderPdf },
  xlsx: { ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', render: renderXlsx },
  docx: { ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', render: renderDocx },
  png: { ext: 'png', mime: 'image/png', render: null },
};
const FILE_ID = /^F-[0-9a-f]{24}$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const MAX_SNAPSHOT_BYTES = 6 * 1024 * 1024;

const safeName = s => String(s ?? 'report').normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 80) || 'report';

export function createReportFiles({ f, dataDir, logger = console }) {
  const dirOf = (projectId, reportId, revision) => join(dataDir, 'reports', safeName(projectId), safeName(reportId), `r${Number(revision)}`);
  const pathOf = (projectId, meta) => join(dirOf(projectId, meta.reportId, meta.revision), `${meta.fileId}.${FORMATS[meta.format].ext}`);

  function save(project, report, format, bytes, fileName) {
    const fileId = `F-${randomBytes(12).toString('hex')}`;
    const dir = dirOf(project.id, report.id, report.revision);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${fileId}.${FORMATS[format].ext}`), bytes);
    const meta = { fileId, reportId: report.id, revision: report.revision, format, fileName, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    f.store(project).reports.addFile(meta);
    return meta;
  }
  const readMeta = (project, meta) => { const p = pathOf(project.id, meta); return existsSync(p) ? readFileSync(p) : null; };

  /** The report with its model snapshot images loaded (for the PDF and Word renderers). */
  function withImages(project, report) {
    return { ...report, model: (report.model ?? []).map(m => { if (!m.fileId) return m; const meta = f.store(project).reports.file(m.fileId); const png = meta ? readMeta(project, meta) : null; return { ...m, png }; }) };
  }

  /** Render the requested formats for this revision (an existing file of the same format and revision is reused). */
  async function exportReport(project, report, formats) {
    const want = [...new Set((formats ?? []).map(String))];
    const bad = want.filter(x => !['pdf', 'xlsx', 'docx'].includes(x));
    if (bad.length || !want.length) throw new ReportError('INVALID_FORMAT', 'Formats must be pdf, xlsx and/or docx.');
    const existing = f.store(project).reports.files(report.id, report.revision);
    const out = [];
    const full = withImages(project, report);
    for (const fmt of want) {
      const have = existing.find(x => x.format === fmt);
      if (have && readMeta(project, have)) { out.push({ ...have, reused: true }); continue; }
      const t0 = Date.now();
      const bytes = await FORMATS[fmt].render(full);
      const name = `${safeName(report.title)}_${report.id}_r${report.revision}.${FORMATS[fmt].ext}`;
      const meta = save(project, report, fmt, bytes, name);
      out.push({ ...meta, renderMs: Date.now() - t0 });
      logger.info?.(`reports: ${report.id} r${report.revision} ${fmt} ${bytes.length} bytes in ${Date.now() - t0} ms`);
    }
    return out;
  }

  /** A stored model snapshot (PNG only, checked by its signature and size). */
  function saveSnapshotImage(project, report, dataUrl) {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''));
    if (!m) throw new ReportError('INVALID_IMAGE', 'A model snapshot must be a PNG data URL.');
    const bytes = Buffer.from(m[1], 'base64');
    if (bytes.length > MAX_SNAPSHOT_BYTES) throw new ReportError('IMAGE_TOO_LARGE', 'The model snapshot is larger than 6 MB.', 413);
    if (!bytes.subarray(0, 8).equals(PNG_MAGIC)) throw new ReportError('INVALID_IMAGE', 'The model snapshot is not a PNG image.');
    return save(project, report, 'png', bytes, `model-snapshot_${report.id}_r${report.revision}.png`);
  }

  /**
   * A file of THIS project, for a session allowed to see its report: { meta, bytes, mime }. Unknown ids, ids of other
   * projects and files of reports generated with configuration rights (for a session without them) are all "not found"
   * or "forbidden", never a path read.
   */
  function download(project, fileId, rights) {
    if (!FILE_ID.test(String(fileId))) throw new ReportError('NOT_FOUND', 'No such file.', 404);
    const meta = f.store(project).reports.file(fileId);
    if (!meta) throw new ReportError('NOT_FOUND', 'No such file in this project.', 404);
    const rep = f.store(project).reports.revision(meta.reportId, meta.revision);
    if (!rep) throw new ReportError('NOT_FOUND', 'The report of this file no longer exists.', 404);
    if (rep.rights && !rights) throw new ReportError('FORBIDDEN', 'This report was generated with configuration rights this session does not have.', 403);
    const bytes = readMeta(project, meta);
    if (!bytes) throw new ReportError('FILE_MISSING', 'The file is recorded but no longer on the server. Export the report again.', 410);
    if (createHash('sha256').update(bytes).digest('hex') !== meta.sha256) throw new ReportError('FILE_CHANGED', 'The stored file does not match its recorded checksum.', 409);
    return { meta, bytes, mime: FORMATS[meta.format].mime };
  }
  return { exportReport, saveSnapshotImage, download, withImages, readMeta };
}
