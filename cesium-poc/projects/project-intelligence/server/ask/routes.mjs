/**
 * Ask the Twin HTTP routes (Project Intelligence, Phase 5.1). All model calls and tool runs happen here, server-side.
 *
 *   GET  /intel/ask/status                    is the assistant configured (model, or why not)
 *   GET  /intel/ask/conversation              this session's current conversation in this project (visible turns)
 *   POST /intel/ask/conversation/new          start a new conversation
 *   POST /intel/ask                           { question, conversationId, context } → SSE events (Accept: text/event-stream) or JSON
 *   GET  /intel/ask/log?limit=                the evaluation log (configuration rights)
 *
 * Isolation: a conversation belongs to (project, session). The session is an HttpOnly cookie (or, for scripted
 * evaluation clients, the same random id in x-pi-ask-session). Permissions are the server's (configuration rights),
 * evaluated on every request; the role in the context is a validated presentation choice only.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { ApsError } from '../../../../shared/server/aps/oauth.mjs';
import { createAnthropicProvider, createRecordingProvider, createReplayProvider } from '../../../../shared/server/ai/modelProvider.mjs';
import { readSecretString } from '../../../../shared/server/liveDc/awsSecret.mjs';
import { apiKeyFromSecret } from '../../../../shared/server/liveDc/askTwin.mjs';
import { ROLES } from '../../src/model/roles.js';
import { ENTRIES, HUBS, entryLabel, hubTabs } from '../../src/model/navigation.js';
import { createAskTools } from './tools.mjs';
import { createOrchestrator, RunError } from './orchestrator.mjs';
import { applyTurn, newConversation, visibleTurns } from './state.mjs';
import { createDirectAnswerer } from './fallback.mjs';

export const DEFAULT_ASK_MODEL = 'claude-opus-5-5';
const SESSION_RE = /^[0-9a-f-]{36}$/;

/** The assistant's model provider from the environment (the same key sources as the other AI features). */
export function askProviderFromEnv(env = process.env, { readSecret = readSecretString } = {}) {
  const replay = String(env.PI_ASK_REPLAY ?? '').trim();
  if (replay) return { provider: createReplayProvider({ path: replay }), label: `replay (${replay})` };
  if (String(env.PI_ASK ?? '').trim() === 'off') return { provider: null, label: 'off (PI_ASK=off)' };
  const model = String(env.PI_ASK_MODEL ?? '').trim() || DEFAULT_ASK_MODEL;
  const effort = String(env.PI_ASK_EFFORT ?? 'medium').trim() || null;
  const apiKey = String(env.ANTHROPIC_API_KEY ?? '').trim();
  const secretName = String(env.ASK_TWIN_ANTHROPIC_SECRET_NAME ?? '').trim();
  if (!apiKey && !secretName) return { provider: null, label: 'not configured (no ANTHROPIC_API_KEY or ASK_TWIN_ANTHROPIC_SECRET_NAME on the server)' };
  const getApiKey = async () => apiKeyFromSecret(await readSecret(secretName, { region: String(env.LIVE_DC_AWS_REGION ?? '').trim() || undefined }), secretName);
  let provider = apiKey ? createAnthropicProvider({ apiKey, model, effort }) : createAnthropicProvider({ model, effort, getApiKey });
  const record = String(env.PI_ASK_RECORD ?? '').trim();
  if (record) provider = createRecordingProvider(provider, { path: record });
  return { provider, label: `${model}${effort ? `, effort ${effort}` : ''}${record ? `, recording` : ''}` };
}

export function createAskRoutes({ facade, root, canConfigure, env = process.env, provider: injected = undefined, dataDir, limits = {}, logger = console }) {
  let info = injected !== undefined ? { provider: injected, label: injected ? injected.name ?? 'injected' : 'off' } : null;
  const providerInfo = () => (info ??= askProviderFromEnv(env));
  const tools = createAskTools(facade);
  const direct = createDirectAnswerer({ tools });
  const forceDirect = () => String(env.PI_ASK_MODE ?? '').trim() === 'direct';
  const logPath = join(dataDir, 'ask-log.jsonl');
  const running = new Map(); // session|project → AbortController (one question at a time per session and project)

  const cookieSession = req => { const m = /(?:^|;\s*)pi_ask=([0-9a-f-]{36})/.exec(String(req.headers?.cookie ?? '')); return m?.[1] ?? null; };
  function sessionOf(req) {
    const s = cookieSession(req) ?? String(req.headers?.['x-pi-ask-session'] ?? '');
    return SESSION_RE.test(s) ? { id: s, fresh: false } : { id: randomUUID(), fresh: true };
  }
  const cookieHeader = sess => (sess.fresh ? { 'set-cookie': `pi_ask=${sess.id}; Path=/; HttpOnly; SameSite=Lax` } : {});
  const send = (res, code, body, sess) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...cookieHeader(sess) }); res.end(JSON.stringify(body)); };
  const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 12);

  /** The screen context, validated against this project (never inferred from labels). */
  function validateScreen(project, raw, toolCtx) {
    const out = { section: null, sub: null, label: 'unknown screen', selected: null, element: null, notes: [] };
    const sec = typeof raw?.section === 'string' ? raw.section : null;
    if (sec && (ENTRIES[sec] || HUBS[sec])) {
      out.section = sec;
      if (HUBS[sec]) { const t = hubTabs(sec, toolCtx.role).find(x => x.id === raw.sub); out.sub = t?.id ?? null; out.label = `${HUBS[sec].label}${t ? ` › ${t.label ?? ENTRIES[t.entry].label}` : ''}`; }
      else out.label = entryLabel(ENTRIES[sec]);
    }
    const p = raw?.params && typeof raw.params === 'object' ? raw.params : {};
    const c = facade.context(project, toolCtx.url);
    const rec = id => c.records.find(r => r.id === id && r.kind !== 'prerequisite');
    const pick = (kind, id) => { const r = kind === 'activity' ? c.full.activities.find(a => a.activityId === id) : rec(id); if (!r) { out.notes.push(`screen selection ${id} is not a record of this project (ignored)`); return null; } return { kind: kind === 'activity' ? 'activity' : r.kind, id, title: r.name ?? r.title ?? r.item ?? r.description ?? id }; };
    const s = v => (typeof v === 'string' && /^[A-Za-z0-9._:$-]{1,80}$/.test(v) ? v : null);
    if (s(p.item)) { const m = /^WI-([a-zA-Z]+)-(.+)$/.exec(p.item); if (m) out.selected = m[1] === 'activity' ? pick('activity', m[2]) : pick(m[1], m[2]); }
    if (!out.selected && s(p.activity)) out.selected = pick('activity', p.activity);
    if (!out.selected && s(p.show)) { const [k, id] = p.show.split(':'); if (id) out.selected = pick(k, id); }
    if (!out.selected && s(p.node)) out.selected = rec(p.node) ? pick(rec(p.node).kind, p.node) : null;
    const el = raw?.element;
    if (el && s(el.model) && /^[0-9A-Za-z_$]{22}$/.test(String(el.globalId ?? ''))) {
      const m = facade.models.list(project).find(x => x.code === el.model);
      if (m && (facade.models.elements(project, m.key) ?? []).some(x => x.globalId === el.globalId)) out.element = { model: el.model, globalId: el.globalId };
      else out.notes.push('the model selection is not an element of this project (ignored)');
    }
    return out;
  }

  function toolContext(project, req, rawCtx) {
    const role = ROLES.some(r => r.id === rawCtx?.role) ? rawCtx.role : 'project-manager';
    const p = new URLSearchParams();
    p.set('role', role);
    const s = (v, n = 40) => (typeof v === 'string' && v.length <= n && /^[\w .:/-]*$/.test(v) ? v : null);
    if (s(rawCtx?.discipline)) p.set('discipline', rawCtx.discipline);
    if (s(rawCtx?.acting, 120)) p.set('acting', rawCtx.acting);
    const a = rawCtx?.assessment ?? {};
    for (const k of ['mode', 'asOf', 'period', 'start', 'end']) if (s(a[k])) p.set(k, a[k]);
    const url = new URL(`http://local/?${p}`);
    return { project, req, url, role, discipline: p.get('discipline'), rights: canConfigure(req).ok, trail: [] };
  }

  function log(entry) {
    try { mkdirSync(dirname(logPath), { recursive: true }); appendFileSync(logPath, `${JSON.stringify(entry)}\n`); } catch (error) { logger.warn?.(`ask log: ${error.message}`); }
  }

  async function ask(project, req, res, body, sess) {
    const pinfo = providerInfo();
    const question = typeof body?.question === 'string' ? body.question.trim() : '';
    if (!question || question.length > 2000) throw new ApsError('INVALID_QUESTION', 400, 'Ask a question (up to 2000 characters).');
    const store = root.forProject(project.id);
    let conv = body.conversationId && SESSION_RE.test(String(body.conversationId)) ? store.askConversationById(sess.id, body.conversationId) : store.askConversation(sess.id);
    if (body.conversationId && !conv) throw new ApsError('NOT_FOUND', 404, 'No such conversation in this project for this session.');
    conv ??= newConversation(project.id);
    if (conv.projectId !== project.id) throw new ApsError('NOT_FOUND', 404, 'No such conversation in this project.');
    const toolCtx = toolContext(project, req, body.context);
    // Phase 5.3: the conversation's visual memory (result sets) and this turn's new sets; the question decides automatic visual actions
    toolCtx.conversation = conv; toolCtx.sets = []; toolCtx.question = question;
    const screen = validateScreen(project, body.context?.screen, toolCtx);
    const lastScreen = conv.turns.at(-1)?.screen ?? null;
    if (lastScreen && lastScreen !== screen.label) screen.changed = true;
    const view = facade.workspaceView(project, toolCtx.url, req);
    const c = facade.context(project, toolCtx.url);
    const accRaw = body.context?.acc ?? {};
    const lastRead = facade.inventoryAt(project);
    const acc = `${project.acc?.linked === false ? 'not linked to an ACC project' : `connectivity reported by the browser: ${['connected', 'not_signed_in', 'error', 'mock_only'].includes(accRaw.state) ? accRaw.state : 'unknown'}`}; last successful read of the project's ACC data: ${lastRead ?? 'never'}; the app works on that cached copy`;
    const context = { project: { id: project.id, name: project.name, kind: project.kind, disclosure: project.disclosure ?? null }, role: ROLES.find(r => r.id === toolCtx.role), persona: view.persona, discipline: toolCtx.discipline, rights: toolCtx.rights,
      screen, assessment: { mode: c.ctx.mode, date: c.ctx.assessmentDate, windowEnd: c.ctx.windowEnd }, acc };
    const sse = /text\/event-stream/.test(String(req.headers?.accept ?? ''));
    const key = `${sess.id}|${project.id}`;
    running.get(key)?.abort();
    const ctrl = new AbortController(); running.set(key, ctrl);
    req.on?.('close', () => { if (!res.writableEnded) ctrl.abort(); });
    const emit = sse ? ev => { if (!res.writableEnded) res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`); } : () => {};
    if (sse) { res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', ...cookieHeader(sess) }); emit({ type: 'context', conversationId: conv.id, screen: screen.label, selected: screen.selected, role: context.role.label, project: project.name, notes: screen.notes }); }
    const started = Date.now();
    const finish = payload => { if (sse) { emit(payload); res.end(); } else send(res, payload.type === 'error' ? 503 : 200, payload, sess); };
    /** Without the AI model: the same tools, a deterministic question mapping, an answer assembled from the results. */
    const runDirect = async reason => { emit({ type: 'status', text: `AI model unavailable (${reason}): answering by direct lookup` }); const r = await direct({ question, conversation: conv, context, toolCtx }); r.answer.display.notice = `${r.answer.notice} Reason: ${reason}.`; return r; };
    try {
      let result;
      if (!pinfo.provider || forceDirect()) result = await runDirect(forceDirect() ? 'direct mode is set on the server' : pinfo.label);
      else {
        try { result = await createOrchestrator({ provider: pinfo.provider, tools, limits }).run({ question, conversation: conv, context, toolCtx, signal: ctrl.signal, onEvent: emit }); }
        catch (error) {
          if (!(error instanceof RunError) || !['PROVIDER', 'PROVIDER_BILLING', 'TIMEOUT', 'NO_ANSWER'].includes(error.code) || ctrl.signal.aborted) throw error;
          // a budget overrun still gets an answer: the direct lookups, labelled as a partial answer
          result = await runDirect(error.code === 'PROVIDER_BILLING' ? 'the model account has no remaining credit' : error.code === 'NO_ANSWER' ? 'the model did not finish within the lookup budget' : 'the model could not be reached');
          if (error.code === 'NO_ANSWER') result.answer.display.partial = true;
        }
      }
      const { answer, trace } = result;
      const paged = toolCtx.trail.at(-1) ?? null;
      answer.lastPaged = paged; answer.display.paging = paged ? { tool: paged.tool, page: paged.page, pages: paged.pages, total: paged.total } : null;
      answer.visualSets = toolCtx.sets;
      applyTurn(conv, { question, answer, role: toolCtx.role, screen, rights: toolCtx.rights, toolNames: trace.calls.map(x => x.tool), refs: answer.refs });
      store.saveAskConversation(sess.id, conv.id, conv);
      log({ at: new Date().toISOString(), project: project.id, session: hash(sess.id), conversation: conv.id, turn: conv.turns.length, role: toolCtx.role, screen: screen.label, selected: screen.selected?.id ?? null,
        tools: trace.calls.map(x => ({ name: x.tool, ms: x.ms, ok: x.ok })), records: answer.focus_entities.map(e => e.id), presentation: answer.presentation, grounded: answer.grounded, mode: answer.mode ?? 'model', actions: answer.actions.map(a => a.type),
        model: trace.model, rounds: trace.rounds, usage: trace.usage, latencyMs: Date.now() - started, error: null });
      finish({ type: 'answer', conversationId: conv.id, turn: conv.turns.length, answer: answer.display, trace: { calls: trace.calls.map(({ resultPreview, ...x }) => x), rounds: trace.rounds, usage: trace.usage, latencyMs: Date.now() - started, model: trace.model } });
    } catch (error) {
      const e = error instanceof RunError ? error : new RunError('The assistant failed unexpectedly.', { code: 'INTERNAL' });
      if (!(error instanceof RunError)) logger.error?.(`ask: ${error?.stack ?? error}`);
      log({ at: new Date().toISOString(), project: project.id, session: hash(sess.id), conversation: conv.id, role: toolCtx.role, error: e.code, latencyMs: Date.now() - started });
      finish({ type: 'error', code: e.code, message: e.code === 'ABORTED' ? 'Stopped.' : e.message, retryable: e.retryable });
    } finally { if (running.get(key) === ctrl) running.delete(key); }
  }

  async function handle(req, res, path, url, method, project, readBody) {
    if (!path.startsWith('/intel/ask')) return false;
    const sess = sessionOf(req);
    if (method === 'GET' && path === '/intel/ask/status') { const i = providerInfo(); send(res, 200, { available: Boolean(i.provider), label: i.label, tools: tools.names() }, sess); return true; }
    // Evaluation only (PI_ASK_TOOL_DEBUG=on): run ONE read-only tool directly, with the same validation and rights.
    // "x-pi-ask-norights: 1" can only DOWNGRADE the rights (to test what a user without configuration rights sees).
    if (method === 'POST' && path === '/intel/ask/tool' && String(env.PI_ASK_TOOL_DEBUG ?? '') === 'on') {
      const body = await readBody(req);
      const ctx = toolContext(project, req, body?.context ?? {});
      if (req.headers['x-pi-ask-norights'] === '1') ctx.rights = false;
      const t0 = Date.now();
      const out = await tools.run(String(body?.name ?? ''), body?.input ?? {}, ctx);
      send(res, 200, { ...out, ms: Date.now() - t0 }, sess); return true;
    }
    if (method === 'GET' && path === '/intel/ask/log') {
      if (!canConfigure(req).ok) throw new ApsError('FORBIDDEN', 403, 'The evaluation log needs configuration rights.');
      const lines = existsSync(logPath) ? readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean) : [];
      const limit = Math.min(500, Number(url.searchParams.get('limit')) || 100);
      send(res, 200, { entries: lines.slice(-limit).map(l => JSON.parse(l)).filter(e => !project || e.project === project.id) }, sess); return true;
    }
    if (!project) throw new ApsError('NO_PROJECT', 409, 'Choose a project first.');
    const store = root.forProject(project.id);
    const rights = canConfigure(req).ok;
    if (method === 'GET' && path === '/intel/ask/conversation') {
      const conv = sess.fresh ? null : store.askConversation(sess.id);
      send(res, 200, { conversation: conv ? { id: conv.id, projectId: conv.projectId, turns: visibleTurns(conv, rights).map(t => ({ n: t.n, question: t.question, answer: t.answer, hidden: t.hidden ?? null, role: t.role, screen: t.screen })) } : null }, sess);
      return true;
    }
    if (method === 'POST' && path === '/intel/ask/conversation/new') {
      const conv = newConversation(project.id);
      store.saveAskConversation(sess.id, conv.id, conv);
      send(res, 200, { conversation: { id: conv.id, projectId: project.id, turns: [] } }, sess); return true;
    }
    if (method === 'POST' && path === '/intel/ask') { await ask(project, req, res, await readBody(req, 200_000), sess); return true; }
    throw new ApsError('NOT_FOUND', 404, 'Unknown Ask the Twin route.');
  }
  return { handle, tools, toolContext, providerInfo, setProvider: p => { info = { provider: p, label: p ? p.name ?? 'injected' : 'off' }; } };
}
