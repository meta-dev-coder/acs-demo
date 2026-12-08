/**
 * Evidence behind one record (GET /intel/evidence/KIND/ID): field-level provenance in one compact table, then the
 * actual sources — the document page it cites (text as extracted), the IFC elements with their properties, the ACC
 * file and version, the check or geometric result — and a "View on model" link for issues and audit findings.
 * Shared by the Investigation drawer, the Delivery drawer and Data & Mapping › Reconciliation.
 */
import { piRequest } from './api.js';
import { esc, icon } from './dom.js';
import { pill, sourceChip } from './components.js';

const KIND_SHOWABLE = new Set(['issue', 'auditFinding']);
const PROV_SHORT = { ACC_MODEL: 'Model', MOCK_ACC: 'MOCK ACC', VTT_SOURCE: 'VTT IFC', VTT_DOCUMENT: 'VTT document', LIVE_ACC: 'ACC', COMPUTED_FINDING: 'Computed', SIMULATED_WORKFLOW: 'Simulated', SUGGESTED: 'Suggested', UNKNOWN: 'Unverified', USER_CONFIRMED: 'User confirmed', SYNTHETIC_DEMO: 'Demo' };
const provTone = v => (/^(VTT|LIVE_ACC|COMPUTED|ACC_MODEL)/.test(v) ? 'ok' : /^SIMULATED|SYNTHETIC/.test(v) ? 'warn' : /^SUGGESTED/.test(v) ? 'info' : 'unk');

/** "View on model" link: the Models screen highlights the elements of an issue or an audit finding. */
export const viewOnModelHref = (kind, id) => `?demo=project-intelligence&section=models&tab=model&show=${encodeURIComponent(`${kind}:${id}`)}`;

function fields(ev) {
  const entries = Object.entries(ev.fieldProvenance ?? {});
  if (!entries.length) return '';
  return `<h4>Where each value comes from</h4><table class="pi-table ev-fields"><tbody>${entries.map(([k, v]) => {
    const [code, ...rest] = v.split(' ');
    return `<tr><td>${esc(k)}</td><td>${pill(provTone(code), PROV_SHORT[code] ?? code)}${rest.length ? ` <span class="pi-small pi-muted">${esc(rest.join(' ').replace(/^\(|\)$/g, ''))}</span>` : ''}</td></tr>`;
  }).join('')}</tbody></table>`;
}

const propTable = obj => {
  const e = Object.entries(obj ?? {}).filter(([, v]) => v !== null && v !== '' && !(typeof v === 'object' && !Object.keys(v).length));
  return e.length ? `<dl class="pi-dl pi-dl-tight">${e.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</dd>`).join('')}</dl>` : '<span class="pi-muted">—</span>';
};

function element(c) {
  if (!c?.ifcClass) return `<li class="ev-el"><code>${esc(c?.globalId ?? '')}</code> <span class="pi-muted">${esc(c?.note ?? '')}</span></li>`;
  return `<li class="ev-el"><div><b>${esc(c.ifcClass)}</b> ${esc(c.name ?? '')}${c.deviceCode ? ` · <b>${esc(c.deviceCode)}</b>` : ''}</div>
    <div class="pi-small pi-muted">${esc(c.model)} V${esc(c.versionNumber)} · ${esc(c.storey ?? c.storeyNative ?? '—')}${c.systems?.length ? ` · ${esc(c.systems.join(', '))}` : ''} · <code>${esc(c.globalId)}</code></div>
    ${Object.keys(c.technical ?? {}).length ? `<details><summary class="pi-small">Technical properties (FI_Tekninen)</summary>${propTable(c.technical)}</details>` : ''}
    ${Object.keys(c.dimensions ?? {}).length ? `<details><summary class="pi-small">Dimensions</summary>${propTable(c.dimensions)}</details>` : ''}</li>`;
}

function page(src) {
  return `<div class="ev-page"><div class="pi-small"><b>${esc(src.fileName)}</b> · page ${src.page}${src.source ? ` · ACC V${esc(src.source.accVersion)} · <code>${esc(src.source.accItemId)}</code>` : ''}</div>
    <pre class="ev-text">${esc(src.lines.join('\n'))}</pre></div>`;
}

export function evidenceHtml(ev) {
  const parts = [];
  parts.push(`<div class="pi-row" style="margin:4px 0 8px">${sourceChip(ev.provenance)}${ev.stale?.length ? ` ${pill('warn', 'Potentially stale')}` : ''}</div>`);
  if (ev.stale?.length) parts.push(`<p class="pi-alert pi-tone-warn">${esc(ev.stale.join(' · '))}. Re-run the check on the current model version.</p>`);
  if (ev.finding) {
    const f = ev.finding;
    parts.push(`<h4>Geometric evidence</h4><dl class="pi-dl"><dt>Rule</dt><dd>${esc(f.ruleLabel)}</dd><dt>Category</dt><dd>${esc(f.category.replace(/_/g, ' '))}</dd>
      <dt>Method</dt><dd>${esc(f.evidence.method)}</dd><dt>Intersecting triangles</dt><dd>${esc(f.evidence.intersectingTrianglePairs ?? '—')}${f.evidence.capped ? '+ (capped)' : ''}</dd>
      <dt>Overlap extent</dt><dd>${f.evidence.overlapExtent ? f.evidence.overlapExtent.map(v => `${Math.round(v * 1000)} mm`).join(' × ') : '—'}</dd>
      <dt>Clash point</dt><dd>${esc(f.point.join(', '))} m (model frame)</dd><dt>Storey</dt><dd>${esc(f.storey ?? '—')}</dd>
      ${f.evidence.openingStatus ? `<dt>Opening</dt><dd>${esc(f.evidence.openingStatus)}</dd>` : ''}<dt>Review</dt><dd>Not reviewed by a person (computed)</dd></dl>`);
  }
  if (ev.check) {
    const c = ev.check;
    parts.push(`<h4>Check result</h4><dl class="pi-dl"><dt>Check</dt><dd>${esc(c.checkId)} · ${esc(c.kind)}</dd><dt>Requirement</dt><dd>${esc(c.title)}</dd>
      ${c.sourceDocument ? `<dt>Source</dt><dd>${esc(c.sourceDocument)}, page ${esc(c.page)}</dd>` : ''}<dt>Model</dt><dd>${esc(c.modelFile)} V${esc(c.modelVersionNumber)}</dd>
      <dt>Expected</dt><dd>${esc(c.expected ?? '—')}</dd><dt>Actual</dt><dd>${esc(c.actual ?? '—')}</dd>
      <dt>Elements</dt><dd>${c.applicable} applicable · ${c.passing} passing · <b>${c.failing} failing</b></dd><dt>Result</dt><dd>${pill(c.result === 'Fail' ? 'bad' : c.result === 'Pass' ? 'ok' : 'unk', c.result)}</dd>
      <dt>Method</dt><dd>${esc(c.method ?? '—')}</dd></dl>`);
  }
  if (ev.elements?.length) parts.push(`<h4>IFC elements (${ev.elements.length})</h4><ul class="ev-els">${ev.elements.map(element).join('')}</ul>`);
  if (ev.scheduleEntries?.length) parts.push(`<h4>Device schedule</h4>${ev.scheduleEntries.map(d => `<div class="ev-dev"><b>${esc(d.deviceId)}</b> ${esc(d.name)} · ${esc(d.location ?? '')} · page ${d.page}
      <ul class="pi-list">${d.parameters.filter(p => p.kind !== 'other').map(p => `<li><span>${esc(p.label)}</span><b>${p.value ? `${esc(p.value)} ${esc(p.unit ?? '')}` : '<span class="pi-text-warn">not stated</span>'}</b></li>`).join('')}</ul>
      ${d.match ? `<p class="pi-small">IFC match: ${pill(d.match.status === 'matched' ? 'ok' : 'warn', d.match.status)} ${esc(d.match.reason)}</p>` : ''}</div>`).join('')}`);
  if (ev.accFile) parts.push(`<h4>ACC file</h4><dl class="pi-dl"><dt>File</dt><dd>${esc(ev.accFile.fileName)}</dd><dt>Item</dt><dd><code>${esc(ev.accFile.accItemId)}</code></dd>
      <dt>Version</dt><dd>V${esc(ev.accFile.accVersion)}${ev.accLive ? ` (live: V${esc(ev.accLive.latestVersion?.versionNumber)})` : ''}</dd><dt>Folder</dt><dd>${esc(ev.accFile.folder)}</dd>
      <dt>Read</dt><dd>${esc(ev.accFile.extraction ?? '—')}${ev.accFile.information ? ` · ${esc(ev.accFile.information)}` : ''}</dd>
      <dt>Authorised?</dt><dd>A file in ACC is not an approval. No ACC review record is read.</dd></dl>`);
  if (ev.approval) parts.push(`<h4>Approval source</h4><p>${pill(ev.approval.source === 'ACC approval' ? 'ok' : 'warn', ev.approval.source)} <span class="pi-small">${esc(ev.approval.note)}</span></p>`);
  for (const s of ev.sources ?? []) parts.push(page(s));
  parts.push(fields(ev));
  if (ev.record?.sourceRefs) parts.push(`<p class="pi-small pi-muted">Source references: ${esc(ev.record.sourceRefs)}</p>`);
  if (KIND_SHOWABLE.has(ev.kind)) parts.push(`<div class="pi-actions"><a class="pi-btn pi-btn-sm" href="${viewOnModelHref(ev.kind, ev.id)}">${icon('cube', 15)} View on model</a></div>`);
  return `<section class="ev">${parts.join('')}</section>`;
}

/** Loads the evidence of a record into an element (appends a section). */
export async function appendEvidence(el, kind, id) {
  const holder = document.createElement('div');
  holder.innerHTML = '<p class="pi-small pi-muted">Loading evidence…</p>';
  el.append(holder);
  try { holder.innerHTML = `<h4 class="ev-title">Evidence</h4>${evidenceHtml(await piRequest(`/intel/evidence/${kind}/${encodeURIComponent(id)}`))}`; }
  catch (error) { holder.innerHTML = `<p class="pi-small pi-muted">No evidence available (${esc(error.message)}).</p>`; }
}
