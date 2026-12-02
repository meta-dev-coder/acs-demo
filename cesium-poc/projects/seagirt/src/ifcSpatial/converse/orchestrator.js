/**
 * The conversation loop for Seagirt's Ask the Twin, run in the page.
 *
 * Each turn: the question goes to the server with the conversation so far and the app's context; Claude answers,
 * or calls tools; the page runs the tools (twinTools.js) and sends the results back; this repeats until Claude
 * gives its answer (give_answer), asks a clarification (ask_clarification), or a limit is reached. The server
 * holds the prompt, the tool list and its own per-turn limits; these are the page's.
 *
 * Earlier turns are kept short: the question and the answer's text only. Their facts carry over through the
 * context block (the assets of earlier answers, the area, the report), not through old tool output.
 */
import { FINAL_TOOLS } from './toolSpecs.js';

export const PAGE_LIMITS = Object.freeze({ rounds: 8, parallel: 4, turnMs: 150_000, historyTurns: 8, resultChars: 24_000 });

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}… (truncated)` : s);

/** Run `fns` with at most `n` at once, results in order. */
async function pool(fns, n) {
  const out = new Array(fns.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, fns.length) }, async () => {
    while (next < fns.length) { const i = next++; out[i] = await fns[i](); }
  }));
  return out;
}

/**
 * @param {{post: (body) => Promise<object>, tools: {run, checkFinal}, context: () => object,
 *   onStep?: (step) => void, now?: () => number, limits?: object}} deps
 *   `post` sends one round to /api/ifc-spatial/converse and returns its JSON (it throws on an HTTP error).
 */
export function createConversation({ post, tools, context, onStep = () => {}, now = Date.now, limits = PAGE_LIMITS }) {
  const conversationId = newId();
  /** Finished turns, as alternating user / assistant messages of text only. */
  const history = [];
  let current = null;

  const contextText = () => `APP CONTEXT (from the app, not typed by the user)\n${JSON.stringify(context())}`;

  /**
   * One user turn.
   * @returns {Promise<{kind: 'answer'|'clarification'|'feature'|'error'|'stopped', value?: object, message?: string, steps: object[], usage: object}>}
   */
  async function ask(question, { signal } = {}) {
    const turnId = newId();
    const turn = { id: turnId, stopped: false };
    current = turn;
    const started = now();
    const steps = [];
    const usage = { in: 0, cached: 0, out: 0, rounds: 0, toolCalls: 0 };
    const messages = [...history.slice(-limits.historyTurns * 2), { role: 'user', content: [{ type: 'text', text: `${contextText()}\n\nUSER: ${question}` }] }];
    const finish = (result, answerText) => {
      if (current === turn) current = null;
      if (['answer', 'clarification', 'feature'].includes(result.kind)) {
        history.push({ role: 'user', content: [{ type: 'text', text: question }] }, { role: 'assistant', content: [{ type: 'text', text: answerText }] });
      }
      return { ...result, steps, usage, ms: now() - started };
    };
    for (let round = 1; round <= limits.rounds; round += 1) {
      if (turn.stopped || signal?.aborted) return finish({ kind: 'stopped' });
      if (now() - started > limits.turnMs) return finish({ kind: 'error', message: 'The investigation took too long; here is what was found so far.' });
      let reply;
      try {
        reply = await post({ conversationId, turnId, messages });
      } catch (error) {
        return finish({ kind: 'error', message: String(error?.message ?? error).slice(0, 300), code: error?.code ?? null });
      }
      if (turn.stopped || signal?.aborted) return finish({ kind: 'stopped' });
      usage.rounds += 1; usage.in += reply.usage?.in ?? 0; usage.cached += reply.usage?.cached ?? 0; usage.out += reply.usage?.out ?? 0;
      const content = reply.content ?? [];
      messages.push({ role: 'assistant', content });
      const calls = content.filter(b => b.type === 'tool_use');
      const work = calls.filter(c => !FINAL_TOOLS.has(c.name));
      const final = calls.find(c => FINAL_TOOLS.has(c.name));
      // The tools of this step, independent of each other, a few at a time.
      const results = await pool(work.map(c => async () => {
        onStep({ tool: c.name, input: c.input, state: 'running' });
        const t0 = now();
        const r = await tools.run(c.name, c.input);
        const step = { tool: c.name, input: c.input, ok: r.ok, error: r.error ?? null, ms: now() - t0 };
        steps.push(step);
        onStep({ ...step, state: 'done' });
        return { c, r };
      }), limits.parallel);
      usage.toolCalls += work.length;
      if (final) {
        const checked = tools.checkFinal(final.name, final.input);
        if (checked.ok) {
          const kind = { give_answer: 'answer', ask_clarification: 'clarification', use_twin_feature: 'feature' }[final.name];
          const said = kind === 'answer' ? checked.value.message : kind === 'clarification' ? checked.value.question
            : `(Handed to the twin's ${checked.value.feature.replace(/_/g, ' ')} feature as: "${checked.value.question}")`;
          return finish({ kind, value: checked.value }, said);
        }
        // A malformed final call: tell Claude and let it try once more.
        results.push({ c: final, r: { ok: false, error: { code: 'INVALID_ARGUMENTS', message: checked.problems.slice(0, 4).join('; ') } } });
      } else if (!work.length) {
        // Plain text with no tool call: that is the answer.
        const text = content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
        if (text) return finish({ kind: 'answer', value: { message: text, assetIds: [], responseType: 'CONVERSATIONAL_ANSWER' } }, text);
        return finish({ kind: 'error', message: 'Claude returned an empty answer.' });
      }
      const answered = new Set(results.map(x => x.c.id));
      const blocks = results.map(({ c, r }) => ({ type: 'tool_result', tool_use_id: c.id, content: clip(JSON.stringify(r.ok ? r.result : { error: r.error }), limits.resultChars), ...(r.ok ? {} : { is_error: true }) }));
      // Every call of the step needs a result, the final one included when it was not accepted.
      for (const c of calls) if (!answered.has(c.id)) blocks.push({ type: 'tool_result', tool_use_id: c.id, content: JSON.stringify({ done: true }) });
      messages.push({ role: 'user', content: blocks });
    }
    return finish({ kind: 'error', message: 'The investigation reached its step limit before finishing.' });
  }

  return {
    id: conversationId, ask,
    /** A turn answered without Claude (a rules chip): kept in the history so later turns can refer to it. */
    note(question, text) {
      if (current) return;
      history.push({ role: 'user', content: [{ type: 'text', text: String(question).slice(0, 2000) }] }, { role: 'assistant', content: [{ type: 'text', text: String(text).slice(0, 2000) }] });
    },
    /** Stop the turn in progress; its answer, if it comes, is dropped. */
    stop() { if (current) current.stopped = true; current = null; },
    history: () => history.map(m => ({ role: m.role, text: m.content[0].text })),
  };
}
