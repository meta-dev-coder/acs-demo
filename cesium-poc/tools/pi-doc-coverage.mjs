/**
 * `node tools/pi-doc-coverage.mjs [out.md]` (dev server on :5199 with PI_ASK_TOOL_DEBUG=on): why each ACC document of a
 * project does or does not have searchable text for Ask the Twin, and which could be processed by EXISTING engines.
 * Read-only. Sources: the ACC inventory (search_documents), the knowledge engine's documents / not-read lists and their
 * classification rules (/intel/knowledge/documents), the requirement and equipment stores (via the tools).
 */
import { writeFileSync } from 'node:fs';
const P = process.argv[3] ?? 'riverside-vtt';
const OUT = process.argv[2] ?? 'projects/project-intelligence/docs/phase5.3-evaluation/document-coverage.md';
const H = { 'content-type': 'application/json', 'x-pi-project': P, ...(process.env.PI_ADMIN_KEY ? { 'x-pi-admin-key': process.env.PI_ADMIN_KEY } : {}) };
const tool = (name, input) => fetch('http://localhost:5199/api/project-intelligence/intel/ask/tool', { method: 'POST', headers: H, body: JSON.stringify({ name, input }) }).then(r => r.json());
const inv = [];
for (let page = 1; page < 10; page += 1) { const r = await tool('search_documents', { view: 'inventory', page, page_size: 50 }); inv.push(...r.result.documents); if (!r.result.paging.more) break; }
const k = await fetch('http://localhost:5199/api/project-intelligence/intel/knowledge/documents', { headers: H }).then(r => r.json());
const processed = new Map(k.documents.map(d => [d.file_name, d]));
const notRead = new Map(k.notRead.map(d => [d.fileName, d]));
const EXT = n => (n.split('.').pop() ?? '').toLowerCase();
const rows = inv.map(d => {
  const pd = processed.get(d.name), nr = notRead.get(d.name);
  const ext = EXT(d.name);
  let state, why, can;
  if (d.contentRead.length) { state = 'searchable'; why = `text extracted by ${d.contentRead.join(', ')}`; can = '—'; }
  else if (pd && /historical/i.test(pd.classification ?? '')) { state = 'processed, no passages'; why = `${pd.classification}: read, but its rows are superseded by the reconciled register (records), so no excerpts are kept`; can = 'not useful: its current content is in the reconciled register records'; }
  else if (pd && /no governance content/i.test(pd.classification ?? '')) { state = 'processed, no passages'; why = `${pd.classification}: read by the knowledge engine, which keeps only governance facts`; can = 'yes — index its parsed rows / paragraphs as passages (small change, no new engine)'; }
  else if (pd) { state = 'processed, no passages'; why = `${pd.classification ?? 'processed'}: the knowledge engine read it but stored no row/paragraph excerpts (prose waits for AI extraction)`; can = 'yes — run the existing knowledge AI extraction (needs model credit), or index its parsed paragraphs as passages (small change)'; }
  else if (['ifc', 'rvt', 'nwc', 'nwd'].includes(ext) || /model/i.test(d.kind ?? '')) { state = 'model'; why = 'a model: converted to geometry and IFC properties (searchable through model queries, not as text)'; can = 'no (by design)'; }
  else if (nr?.category === 'ignore') { state = 'excluded'; why = `classification rule "${nr.rule}" (${nr.categoryLabel})`; can = 'no (placeholder / README)'; }
  else if (nr?.category === 'historical') { state = 'excluded'; why = `classification rule "${nr.rule}": an original copy superseded by the reconciled registers`; can = 'possible but would duplicate the reconciled registers'; }
  else if (['zip'].includes(ext)) { state = 'not read'; why = 'archive: not unpacked by any engine'; can = 'yes if unpacked (its files would then be classified like any other)'; }
  else if (nr) { state = 'not read'; why = `classified ${nr.categoryLabel ?? nr.category}${nr.rule ? ` (${nr.rule})` : ''}, not processed yet`; can = ['pdf', 'docx', 'xlsx', 'csv', 'txt'].includes(ext) ? 'yes — the existing parser supports this format; process it in Knowledge (or Requirements / Equipment if it is one)' : 'format not supported by the parser'; }
  else { state = 'not read'; why = 'not in the knowledge engine\'s lists'; can = ['pdf', 'docx', 'xlsx', 'csv', 'txt'].includes(ext) ? 'yes — supported format' : 'format not supported'; }
  return { name: d.name, kind: d.kind ?? '', folder: d.folder ?? '', cde: d.cdeState ?? '', state, why, can };
});
const count = k2 => rows.reduce((m, r) => { m[r[k2]] = (m[r[k2]] ?? 0) + 1; return m; }, {});
const md = [`# Document coverage — ${P}`, '', `Generated ${new Date().toISOString()} from the live data. ${rows.length} ACC documents; ${rows.filter(r => r.state === 'searchable').length} have searchable text.`, '',
  '| State | Documents |', '|---|---|', ...Object.entries(count('state')).map(([s, n]) => `| ${s} | ${n} |`), '',
  '**Could additional documents be processed with the existing engines?**', '', ...rows.filter(r => /^yes/.test(r.can)).map(r => `- ${r.name} — ${r.can}`), '',
  '| Document | Kind | Folder | CDE | State | Why | Can it be processed? |', '|---|---|---|---|---|---|---|', ...rows.map(r => `| ${r.name} | ${r.kind} | ${r.folder} | ${r.cde} | ${r.state} | ${r.why.replace(/\|/g, '/')} | ${r.can} |`)].join('\n');
writeFileSync(OUT, md);
console.log(Object.entries(count('state')), rows.filter(r => /^yes/.test(r.can)).map(r => r.name));
