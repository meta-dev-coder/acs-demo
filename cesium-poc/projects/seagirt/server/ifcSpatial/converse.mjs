/**
 * Seagirt Ask the Twin conversations: one model round (POST /api/ifc-spatial/converse).
 *
 * The page runs the conversation loop and the tools (every Seagirt engine runs in the page); this endpoint holds
 * what the page must not control: the Anthropic key, the system prompt (conversePrompt.mjs), the tool list
 * (src/ifcSpatial/converse/toolSpecs.js), the model and the limits. Each call is one round: the page sends the
 * conversation so far (its own turns, Claude's tool calls and the tool results it computed) and gets Claude's
 * next step back: text, tool calls, or the final give_answer / ask_clarification.
 *
 * Checked on every round: the message shape and roles, that every tool call names a listed tool and every tool
 * result answers a call of the previous step, the size of the body, the rounds and tool calls of the turn (counted
 * here, not trusted from the page), the daily token budget and a per-session rate limit. On the turn's last round
 * Claude is required to answer. One JSON log line per round, without the question text or tool contents.
 *
 * Off unless SEAGIRT_CONVERSE=on. Key as for I-595 (ANTHROPIC_API_KEY or ASK_TWIN_ANTHROPIC_SECRET_NAME).
 * SEAGIRT_CONVERSE_MODEL (default claude-sonnet-5), SEAGIRT_CONVERSE_EFFORT (default medium),
 * SEAGIRT_CONVERSE_DAILY_TOKENS (default 5,000,000 weighted tokens; 0 = no limit).
 */
import { join } from 'node:path';
import { apiKeyFromSecret, createAskLimiter } from '../../../../shared/server/liveDc/askTwin.mjs';
import { readSecretString } from '../../../../shared/server/liveDc/awsSecret.mjs';
import { createAnthropicProvider } from '../../../../shared/server/ai/modelProvider.mjs';
import { createSpendGuard } from '../../../../shared/server/ai/spendGuard.mjs';
import { apiTools, FINAL_TOOLS, TOOL_NAMES } from '../../src/ifcSpatial/converse/toolSpecs.js';
import { PROMPT_VERSION, SYSTEM_PROMPT } from './conversePrompt.mjs';

export const CONVERSE_PATH = '/api/ifc-spatial/converse';
export const DEFAULT_CONVERSE_MODEL = 'claude-sonnet-5';
export const DEFAULT_CONVERSE_DAILY_TOKENS = 5_000_000;
export const LIMITS = Object.freeze({
  body: 400_000, messages: 80, text: 12_000, toolResult: 30_000, id: 80,
  rounds: 8, toolCalls: 24, turnMs: 180_000, turnsPerMinute: 20, maxTokens: 6000,
});

export class ConverseError extends Error {
  constructor(code, status, message) { super(message); this.code = code; this.status = status; }
}
const bad = message => new ConverseError('INVALID', 400, message);
const str = (v, n, what) => {
  if (typeof v !== 'string') throw bad(`${what} must be text.`);
  if (v.length > n) throw bad(`${what} is too long.`);
  return v;
};
const ID = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * The request as Claude may see it: only text, tool_use and tool_result blocks, tool names from the list,
 * every tool_result answering a tool_use of the step before, and every tool_use answered.
 * @returns {{conversationId: string, turnId: string, messages: object[]}}
 */
export function cleanRequest(body) {
  if (!body || typeof body !== 'object') throw bad('The body must be an object.');
  const conversationId = str(body.conversationId, LIMITS.id, 'conversationId');
  const turnId = str(body.turnId, LIMITS.id, 'turnId');
  if (!ID.test(conversationId) || !ID.test(turnId)) throw bad('conversationId and turnId must be short ids.');
  const list = body.messages;
  if (!Array.isArray(list) || !list.length) throw bad('messages must be a non-empty list.');
  if (list.length > LIMITS.messages) throw bad(`At most ${LIMITS.messages} messages.`);
  const messages = [];
  let pending = null;   // tool_use ids the next user message must answer
  list.forEach((m, i) => {
    const role = m?.role;
    if (role !== (i % 2 === 0 ? 'user' : 'assistant')) throw bad('Messages must alternate, starting with the user.');
    const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content;
    if (!Array.isArray(blocks) || !blocks.length) throw bad('Each message needs content.');
    const out = [];
    const answered = new Set();
    for (const b of blocks) {
      if (b?.type === 'text') out.push({ type: 'text', text: str(b.text, LIMITS.text, 'Text') });
      else if (b?.type === 'tool_use' && role === 'assistant') {
        if (!TOOL_NAMES.has(b.name)) throw bad(`Unknown tool ${String(b.name).slice(0, 40)}.`);
        if (!ID.test(String(b.id ?? ''))) throw bad('A tool call needs an id.');
        if (!b.input || typeof b.input !== 'object' || Array.isArray(b.input)) throw bad('A tool call needs an input object.');
        out.push({ type: 'tool_use', id: b.id, name: b.name, input: b.input });
      } else if (b?.type === 'tool_result' && role === 'user') {
        if (!pending?.has(b.tool_use_id)) throw bad('A tool result must answer a tool call of the previous step.');
        answered.add(b.tool_use_id);
        out.push({ type: 'tool_result', tool_use_id: b.tool_use_id, content: str(b.content, LIMITS.toolResult, 'A tool result'), ...(b.is_error ? { is_error: true } : {}) });
      } else throw bad(`A ${role} message cannot carry ${String(b?.type).slice(0, 20)}.`);
    }
    if (role === 'user' && pending?.size && [...pending].some(id => !answered.has(id))) throw bad('Every tool call needs its result.');
    pending = role === 'assistant' ? new Set(out.filter(b => b.type === 'tool_use').map(b => b.id)) : null;
    messages.push({ role, content: out });
  });
  if (messages.at(-1).role !== 'user') throw bad('The last message must be the user\'s (a question or tool results).');
  if (JSON.stringify(messages).length > LIMITS.body) throw bad('The conversation is too long.');
  return { conversationId, turnId, messages };
}

export function converseProviderFromEnv(env, { readSecret = readSecretString, make = createAnthropicProvider } = {}) {
  if (!/^(on|true|1|yes)$/i.test(String(env.SEAGIRT_CONVERSE ?? '').trim())) return { provider: null, reason: 'off (SEAGIRT_CONVERSE is not on)' };
  const apiKey = String(env.ANTHROPIC_API_KEY ?? '').trim();
  const secretName = String(env.ASK_TWIN_ANTHROPIC_SECRET_NAME ?? '').trim();
  if (!apiKey && !secretName) return { provider: null, reason: 'off (no key: set ANTHROPIC_API_KEY or ASK_TWIN_ANTHROPIC_SECRET_NAME)' };
  const model = String(env.SEAGIRT_CONVERSE_MODEL ?? '').trim() || DEFAULT_CONVERSE_MODEL;
  const effort = String(env.SEAGIRT_CONVERSE_EFFORT ?? 'medium').trim() || null;
  const region = String(env.LIVE_DC_AWS_REGION ?? '').trim() || undefined;
  const getApiKey = async () => apiKeyFromSecret(await readSecret(secretName, { region, policyHint: 'allow secretsmanager:GetSecretValue on it' }), secretName);
  const provider = apiKey ? make({ apiKey, model, effort }) : make({ model, effort, getApiKey });
  return { provider, reason: `${model}${effort ? `, effort ${effort}` : ''}${apiKey ? '' : ` (key from secret ${secretName})`}` };
}

/**
 * @param {{env?: object, logger?: Console, provider?: object|null, stateDir?: string|null, spend?: object|null,
 *   limiter?: object, clientKey?: (req) => string, now?: () => number, timeoutMs?: number}} [options]
 */
export function createConverseApi({ env = process.env, logger = console, provider: injected, stateDir = null, spend = null, limiter = null,
  clientKey = req => req.askClient || req.headers?.cookie || req.socket?.remoteAddress || 'local', now = Date.now, timeoutMs = 90_000 } = {}) {
  const fromEnv = injected === undefined ? converseProviderFromEnv(env) : { provider: injected, reason: injected ? (injected.name ?? 'injected') : 'off' };
  const provider = fromEnv.provider;
  const raw = String(env.SEAGIRT_CONVERSE_DAILY_TOKENS ?? '').trim();
  const budget = raw !== '' && Number.isFinite(Number(raw)) ? Math.max(0, Number(raw)) : DEFAULT_CONVERSE_DAILY_TOKENS;
  const guard = spend ?? createSpendGuard({ dailyTokens: budget, statePath: stateDir ? join(stateDir, 'converse-spend.json') : null, logger, now });
  const limit = limiter ?? createAskLimiter({ limit: LIMITS.turnsPerMinute, windowMs: 60_000, now });
  const tools = apiTools();
  // Rounds and tool calls per turn, counted here. Keyed by the client and the turn, kept for the turn's lifetime.
  const turns = new Map();
  const stats = { rounds: 0, turns: 0, failed: 0 };

  const send = (res, status, payload) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(payload));
  };
  const readBody = req => new Promise((resolve, reject) => {
    let size = 0; const parts = [];
    req.on('data', chunk => { size += chunk.length; if (size <= LIMITS.body) parts.push(chunk); });
    req.on('end', () => {
      if (size > LIMITS.body) return reject(new ConverseError('BODY_TOO_LARGE', 413, 'The request body is too large.'));
      try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch { reject(new ConverseError('INVALID_JSON', 400, 'The body is not JSON.')); }
    });
    req.on('error', reject);
  });

  /** This round of the turn, or a refusal when the turn is spent. */
  function admit(key, request) {
    for (const [k, t] of turns) if (now() - t.startedAt > LIMITS.turnMs * 2) turns.delete(k);
    const id = `${key}|${request.conversationId}|${request.turnId}`;
    let turn = turns.get(id);
    if (!turn) {
      if (!limit.take(key)) throw new ConverseError('RATE', 429, 'Too many questions in a minute; try again shortly.');
      turn = { startedAt: now(), rounds: 0, toolCalls: 0 };
      turns.set(id, turn);
      stats.turns += 1;
    }
    if (turn.rounds >= LIMITS.rounds) throw new ConverseError('TURN_SPENT', 429, 'This question has used all its steps.');
    if (now() - turn.startedAt > LIMITS.turnMs) throw new ConverseError('TURN_TIMEOUT', 429, 'This question took too long.');
    turn.rounds += 1;
    return turn;
  }

  async function round(request, turn) {
    const started = now();
    stats.rounds += 1;
    // The last round, or the tool-call budget spent: Claude must answer with what it has.
    const mustAnswer = turn.rounds >= LIMITS.rounds || turn.toolCalls >= LIMITS.toolCalls;
    const response = await provider.complete({
      system: SYSTEM_PROMPT, messages: request.messages, tools,
      toolChoice: mustAnswer ? { type: 'tool', name: 'give_answer' } : { type: 'auto' },
      maxTokens: LIMITS.maxTokens, signal: AbortSignal.timeout(timeoutMs),
    });
    guard.record?.(response.usage ?? {});
    // Only text and calls of listed tools go back to the page.
    const content = (response.content ?? []).filter(b => b.type === 'text' || (b.type === 'tool_use' && TOOL_NAMES.has(b.name)))
      .map(b => (b.type === 'text' ? { type: 'text', text: b.text } : { type: 'tool_use', id: b.id, name: b.name, input: b.input }));
    const calls = content.filter(b => b.type === 'tool_use');
    turn.toolCalls += calls.filter(c => !FINAL_TOOLS.has(c.name)).length;
    const u = response.usage ?? {};
    logger.log?.(JSON.stringify({ event: 'seagirt_converse', prompt: PROMPT_VERSION, model: provider.model ?? null, conv: request.conversationId, turn: request.turnId,
      round: turn.rounds, ms: now() - started, stop: response.stop_reason ?? null, tools: calls.map(c => c.name), forced: mustAnswer,
      in: u.input_tokens ?? null, cached: u.cache_read_input_tokens ?? null, written: u.cache_creation_input_tokens ?? null, out: u.output_tokens ?? null }));
    return { content, stopReason: response.stop_reason ?? null, round: turn.rounds, roundsLeft: LIMITS.rounds - turn.rounds,
      toolCallsLeft: Math.max(0, LIMITS.toolCalls - turn.toolCalls), usage: { in: u.input_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0, out: u.output_tokens ?? 0 } };
  }

  async function handle(req, res) {
    const path = String(req.url ?? '').split('?')[0];
    if (path !== CONVERSE_PATH && path !== `${CONVERSE_PATH}/status`) return false;
    if (path.endsWith('/status')) {
      if (req.method !== 'GET') return send(res, 405, { error: { code: 'METHOD', message: 'GET only.' } }), true;
      return send(res, 200, { enabled: Boolean(provider), model: provider?.model ?? null, prompt: PROMPT_VERSION, limits: { rounds: LIMITS.rounds, toolCalls: LIMITS.toolCalls, turnMs: LIMITS.turnMs }, usage: guard.status?.() ?? null }), true;
    }
    if (req.method !== 'POST') { req.resume(); return send(res, 405, { error: { code: 'METHOD', message: 'POST only.' } }), true; }
    if (!provider) { req.resume(); return send(res, 503, { error: { code: 'OFF', message: `Conversations with Claude are ${fromEnv.reason}.` } }), true; }
    try {
      const request = cleanRequest(await readBody(req));
      const blocked = guard.blocked?.();
      if (blocked) return send(res, 429, { error: { code: 'BUDGET', message: blocked } }), true;
      const turn = admit(clientKey(req), request);
      return send(res, 200, await round(request, turn)), true;
    } catch (error) {
      if (error instanceof ConverseError) return send(res, error.status, { error: { code: error.code, message: error.message } }), true;
      stats.failed += 1;
      logger.warn?.(`seagirt converse: ${String(error?.message ?? error).slice(0, 200)}`);
      return send(res, 502, { error: { code: 'MODEL', message: 'Claude could not be reached; the question was not answered.' } }), true;
    }
  }

  return {
    handle,
    middleware: (req, res, next) => { handle(req, res).then(done => { if (!done) next(); }, next); },
    enabled: Boolean(provider), label: fromEnv.reason, stats: () => ({ ...stats, usage: guard.status?.() ?? null }),
  };
}
