/**
 * Floor resolution shared by the Project Overview and the Activity Investigation: a schedule floor ("Level 2") is
 * placed on a model storey only by the SAME name ("Level 2", "Level_02"). A storey with only the same number
 * ("02_Kerros") or the same elevation is a candidate, disclosed as unconfirmed and never applied. Nothing here
 * approves an alias.
 */
export const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const levelNo = s => { const m = /(?:level|floor|storey|^l)[\s_-]*0*(\d+)/i.exec(String(s ?? '')) ?? /^0*(\d+)[_\s-]/.exec(String(s ?? '')); return m ? Number(m[1]) : null; };

/** Per model entry: its storey for a schedule floor by name (storey) or by number only (candidate). */
export function floorMatch(entries, level) {
  const n = levelNo(level), out = [];
  for (const e of entries) {
    const storeys = e.index?.storeys ?? [];
    const byName = storeys.find(s => norm(s.name) === norm(level) || (n !== null && /^level/i.test(s.name) && levelNo(s.name) === n && /^level[\s_]*0*\d+$/i.test(s.name)));
    const byNo = byName ? null : storeys.find(s => n !== null && levelNo(s.name) === n);
    out.push({ code: e.code, label: e.name && e.name !== e.fileName ? e.name : e.discipline ?? e.code, storey: byName ?? null, candidate: byNo ?? null, elevation: (byName ?? byNo)?.elevation ?? null });
  }
  return out;
}

/** The project's reference model entry (configured), else an architectural model, else the first. */
export const referenceOf = entries => entries.find(e => e.reference) ?? entries.find(e => /architect/i.test(e.discipline ?? '')) ?? entries[0] ?? null;
