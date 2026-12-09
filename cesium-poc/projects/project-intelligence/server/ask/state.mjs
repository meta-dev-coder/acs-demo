/**
 * Ask the Twin conversation state (Phase 5.1): STRUCTURED, BOUNDED and deterministic.
 *
 * The model does not get an ever-growing transcript. Each request carries:
 *   - the last few turns verbatim but short (question + the answer's headline and summary);
 *   - a state block: the current FOCUS (what "it" refers to), the entities discussed (ids, kinds, titles, turn), the
 *     named RESULT SETS ("these", "them", "the first one"), resolved responsibilities and the last draft;
 *   - older turns compressed to one line each, keeping every record id and evidence reference.
 * Summarisation is deterministic (no model call), so exact identifiers are never paraphrased away.
 *
 * Every turn records the permission level it was answered with; a conversation read back with lower permissions hides
 * the content of the more privileged turns (ids stay, contact details and answers do not).
 */
import { randomUUID } from 'node:crypto';

export const LIMITS = Object.freeze({ verbatimTurns: 4, storedTurns: 30, entities: 60, resultSets: 8, summaryChars: 420, visualSets: 12 });

export function newConversation(projectId) {
  return { id: randomUUID(), projectId, createdAt: new Date().toISOString(), turns: [], entities: [], resultSets: [], focus: [], responsibilities: [], lastDraft: null, roleHistory: [] };
}

const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Adds one answered turn. `answer` is the validated answer (ids already checked against this turn's lookups). */
export function applyTurn(conv, { question, answer, role, screen, rights, toolNames, refs, at = new Date().toISOString() }) {
  const n = conv.turns.length + 1;
  const ents = new Map(conv.entities.map(e => [e.id, e]));
  for (const e of answer.entitiesSeen ?? []) ents.set(e.id, { ...ents.get(e.id), ...e, lastTurn: n });
  for (const e of answer.focus_entities ?? []) ents.set(e.id, { ...ents.get(e.id), ...e, lastTurn: n });
  conv.entities = [...ents.values()].sort((a, b) => b.lastTurn - a.lastTurn).slice(0, LIMITS.entities);
  if (answer.focus_entities?.length) conv.focus = answer.focus_entities.map(e => e.id);
  if (answer.result_set?.ids?.length) conv.resultSets = [{ label: clip(answer.result_set.label, 80), ids: answer.result_set.ids.slice(0, 40), turn: n }, ...conv.resultSets].slice(0, LIMITS.resultSets);
  if (answer.responsibilities?.length) conv.responsibilities = answer.responsibilities.slice(0, 12);
  if (answer.draft) conv.lastDraft = { ...answer.draft, turn: n };
  // visual result sets (elements / records) for "these", "only those", "the first one": newest kept, bounded
  if (answer.visualSets?.length) {
    conv.visualSetCounter = (conv.visualSetCounter ?? 0) + answer.visualSets.length;
    conv.visualSets = [...(conv.visualSets ?? []), ...answer.visualSets.map(x => ({ ...x, turn: n }))].slice(-LIMITS.visualSets);
  }
  if (answer.lastPaged) conv.lastPaged = { ...answer.lastPaged, turn: n }; else if (answer.lastPaged === null) conv.lastPaged = null;
  if (role && conv.roleHistory.at(-1) !== role) conv.roleHistory.push(role);
  conv.turns.push({ n, at, question: clip(question, 600), headline: clip(answer.headline, 160), summary: clip(answer.summary, LIMITS.summaryChars), presentation: answer.presentation,
    entityIds: [...new Set([...(answer.focus_entities ?? []), ...(answer.entitiesSeen ?? [])].map(e => e.id))].slice(0, 20), refs: refs ?? [], tools: toolNames ?? [], role, screen: screen?.label ?? null, rights: Boolean(rights), answer: answer.display ?? null });
  if (conv.turns.length > LIMITS.storedTurns) conv.turns = conv.turns.slice(-LIMITS.storedTurns);
  conv.updatedAt = at;
  return conv;
}

/** The turns a session with `rights` may see (more privileged turns: content hidden, ids kept). */
export function visibleTurns(conv, rights) {
  return conv.turns.map(t => (t.rights && !rights ? { ...t, summary: '', answer: null, hidden: 'This answer was given with permissions this session no longer has.' } : t));
}

/** Messages for the model: the last few turns, short; older turns go to the state block. */
export function historyMessages(conv, rights) {
  const turns = visibleTurns(conv, rights).slice(-LIMITS.verbatimTurns);
  const out = [];
  for (const t of turns) {
    out.push({ role: 'user', content: t.question });
    out.push({ role: 'assistant', content: t.hidden ? `(${t.hidden})` : `${t.headline}${t.summary ? `\n${t.summary}` : ''}${t.entityIds.length ? `\n[records: ${t.entityIds.join(', ')}]` : ''}` });
  }
  return out;
}

/** The structured state block (focus, entities, result sets, older turns), bounded. */
export function stateBlock(conv, rights) {
  if (!conv.turns.length) return 'No earlier turns in this conversation.';
  const byId = new Map(conv.entities.map(e => [e.id, e]));
  const name = id => { const e = byId.get(id); return e ? `${id} (${e.kind}${e.title ? `: ${clip(e.title, 70)}` : ''})` : id; };
  const lines = [];
  if (conv.focus.length) lines.push(`Current focus ("it", "this"): ${conv.focus.map(name).join('; ')}`);
  conv.resultSets.slice(0, 4).forEach((r, i) => lines.push(`${i === 0 ? 'Latest result set ("these", "them", "the first one")' : `Earlier result set (turn ${r.turn})`}: ${r.label} = [${r.ids.map((id, k) => `${k + 1}. ${name(id)}`).join('; ')}]`));
  if (conv.responsibilities.length && rights) lines.push(`Responsibilities resolved earlier: ${conv.responsibilities.map(x => `${x.record}: ${x.role}`).join('; ')}`);
  else if (conv.responsibilities.length) lines.push(`Responsibilities resolved earlier (roles only): ${conv.responsibilities.map(x => `${x.record}: ${x.role}`).join('; ')}`);
  if (conv.lastDraft) lines.push(`Last draft: ${conv.lastDraft.type} for ${conv.lastDraft.recordId} (turn ${conv.lastDraft.turn})`);
  if (conv.visualSets?.length) lines.push(`Result sets (use their ids with refine_result_set / model_view; the latest is what "these", "those", "only those" mean): ${conv.visualSets.slice(-6).map(x => `${x.id} = ${x.kind} "${x.label}" (${x.items.length}${x.total > x.items.length ? ` of ${x.total}` : ''}, turn ${x.turn})${x.rights && !rights ? ' [not available with current permissions]' : ''}`).join('; ')}`);
  if (conv.lastPaged) lines.push(`Last paged lookup: ${conv.lastPaged.tool} ${JSON.stringify(conv.lastPaged.input)} showed page ${conv.lastPaged.page} of ${conv.lastPaged.pages} (${conv.lastPaged.total} in total)`);
  const recent = new Set(conv.turns.slice(-LIMITS.verbatimTurns).map(t => t.n));
  const older = visibleTurns(conv, rights).filter(t => !recent.has(t.n));
  if (older.length) lines.push(`Earlier turns: ${older.map(t => `T${t.n} "${clip(t.question, 80)}" → ${t.hidden ? 'hidden' : clip(t.headline, 70)} [${t.entityIds.slice(0, 8).join(', ')}]`).join(' | ')}`);
  lines.push(`Other records discussed: ${conv.entities.filter(e => !conv.focus.includes(e.id)).slice(0, 25).map(e => name(e.id)).join('; ') || 'none'}`);
  if (conv.roleHistory.length > 1) lines.push(`Role perspective changed during the conversation: ${conv.roleHistory.join(' → ')} (the facts are the same; emphasis changes).`);
  return lines.join('\n');
}

/** Ids the conversation already knows (so "it"/"them" can be referred to without a new lookup). */
export const knownIds = conv => new Set([...conv.entities.map(e => e.id), ...conv.resultSets.flatMap(r => r.ids), ...conv.focus]);
