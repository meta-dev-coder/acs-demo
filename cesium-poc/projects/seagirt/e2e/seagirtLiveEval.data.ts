/**
 * The live evaluation set for Seagirt's Ask the Twin conversations (real Claude; opt-in, see the "zz live eval"
 * tests in ifcSpatial.spec.ts). Multi-turn conversations over the test fixtures, phrased the way people ask:
 * direct, ambiguous, informal, contextual, spatial, electrical, document, report and email questions, and
 * paraphrases that appear nowhere in the rules or the question bank.
 *
 * Each turn is graded on what happened, not on wording: the tools called and their arguments, the kind of
 * ending (answer, clarification, hand-off), the asset ids in the answer, the map, the reports and drafts.
 * `check` returns the problems it found (empty: passed). Expected ids come from earlier tool results where the
 * fixture does not fix them.
 */

export type Obs = {
  q: string;
  calls: { name: string; input: any; result?: any; isError?: boolean }[];
  final: { name: string; input: any } | null;
  kind: string | null; // answer | clarification | feature | error (fell back to the rules)
  ms: number;
  usage: { in: number; cached: number; out: number; rounds: number; toolCalls: number } | null;
  askIds: string[];
  ctx: any; // the app context after the turn
};
export type EvalTurn = {
  q: string;
  category: 'direct' | 'ambiguous' | 'informal' | 'contextual' | 'spatial' | 'electrical' | 'document' | 'report' | 'email' | 'paraphrase';
  /** At least one of these tools is called (tool selection). */
  tools?: string[];
  /** None of these is called. */
  notTools?: string[];
  /** How the turn ends; default: an answer or a hand-off, not a clarification. */
  final?: 'answer' | 'clarification' | 'feature' | 'answer|feature' | 'any';
  check?: (o: Obs, before: Obs[]) => string[];
  /** The question is answerable from the fixture (a "cannot determine" answer counts against it). Default true. */
  answerable?: boolean;
  /** Turns whose subject comes from earlier turns ("it", "these", "the second one"). */
  reference?: boolean;
};
export type EvalConversation = {
  id: string;
  fixture: 'network' | 'reports';
  status?: Record<string, Record<string, string>>;
  /** Select the asset before the first turn. */
  select?: string;
  /** Select an area around these assets before the first turn. */
  area?: string[];
  turns: EvalTurn[];
};

const NO_POWER = { PowerStatus: 'No power', StatusDate: '2026-11-28' };
const DEGRADED = { PowerStatus: 'Powered', StatusFlag: 'Overheating', StatusDate: '2026-11-28' };
const STATUS = { 'STS-02': NO_POWER, 'STS-11': NO_POWER, 'STS-07': DEGRADED, 'TX-3': DEGRADED };

const called = (o: Obs, name: string) => o.calls.filter(c => c.name === name);
const answerIds = (o: Obs) => (o.final?.name === 'give_answer' ? o.final.input.assetIds ?? [] : []);
const need = (ok: boolean, problem: string) => (ok ? [] : [problem]);
const includesAll = (have: string[], want: string[]) => want.every(x => have.includes(x));
const txOf = (chain: string[] = []) => chain.filter(x => /^TX-/.test(x)).at(-1);
const currentReport = (o: Obs) => o.ctx?.reports?.find((r: any) => r.current) ?? null;

export const CONVERSATIONS: EvalConversation[] = [
  {
    id: 'N1-status-informal', fixture: 'network', status: STATUS,
    turns: [
      { q: 'how many cranes have we got on site?', category: 'direct', tools: ['get_overview', 'find_assets'] },
      { q: "and which of them aren't working right now?", category: 'contextual', reference: true, tools: ['find_assets'],
        check: o => [...need(includesAll(answerIds(o), ['STS-02', 'STS-11', 'STS-07']), 'the answer misses a crane with no power or degraded'),
          ...need(!answerIds(o).includes('TX-3'), 'a transformer was listed as a crane')] },
      { q: 'stick them on the map for me', category: 'informal', reference: true,
        check: o => need(includesAll(o.askIds, ['STS-02', 'STS-11']), 'the cranes are not highlighted on the map') },
    ],
  },
  {
    id: 'N2-electrical-selected', fixture: 'network', status: STATUS, select: 'STS-05',
    turns: [
      { q: "where's this one getting its power from?", category: 'electrical', reference: true, tools: ['trace_supply'],
        check: o => need(called(o, 'trace_supply').some(c => c.input.assetId === 'STS-05'), 'the selected asset was not traced') },
      { q: 'and if the transformer feeding it trips?', category: 'electrical', reference: true, tools: ['simulate_outage', 'find_alternate_supply'],
        check: (o, b) => { const tx = txOf(called(b[0], 'trace_supply')[0]?.result?.chain); const used = [...called(o, 'simulate_outage').flatMap(c => c.input.assetIds ?? []), ...called(o, 'find_alternate_supply').map(c => c.input.failedId)];
          return need(Boolean(tx) && used.includes(tx!), `the supplying transformer ${tx ?? '(none traced)'} was not the one failed`); } },
      { q: 'could it be fed from somewhere else?', category: 'electrical', reference: true, tools: ['find_alternate_supply', 'simulate_outage'] },
      { q: "show me everything that'd go dark", category: 'informal', reference: true,
        check: (o, b) => { const lost = [...b[1].calls.filter(c => c.name === 'simulate_outage').flatMap(c => c.result?.losesSupply ?? [])];
          return need(lost.length > 0 && lost.filter(x => o.askIds.includes(x)).length >= Math.min(lost.length, 5), 'the assets losing supply are not on the map'); } },
    ],
  },
  {
    id: 'N3-clarification', fixture: 'network', status: STATUS,
    turns: [
      { q: 'What happens if the main transformer fails?', category: 'ambiguous', final: 'clarification',
        check: o => { const opts = (o.final?.input.options ?? []).map((x: any) => x.assetId); return need(includesAll(opts, ['TX-M1', 'TX-M2']), 'the options are not TX-M1 and TX-M2'); } },
      { q: 'the 2nd one', category: 'contextual', reference: true, tools: ['simulate_outage'],
        check: (o, b) => { const second = (b[0].final?.input.options ?? [])[1]?.assetId; return need(called(o, 'simulate_outage').some(c => c.input.assetIds?.includes(second)), `the second option (${second}) was not simulated`); } },
    ],
  },
  {
    id: 'N4-spatial', fixture: 'network', status: STATUS,
    turns: [
      { q: 'list the substations', category: 'direct', tools: ['find_assets', 'get_overview'] },
      { q: 'which high-mast lights are close to the first one?', category: 'spatial', reference: true, tools: ['find_nearby'] },
      { q: 'of those, which actually get their power through it?', category: 'spatial', reference: true, tools: ['get_downstream', 'check_supply_relationship', 'trace_supply', 'simulate_outage'],
        check: (o, b) => { const near = new Set(b[1].calls.filter(c => c.name === 'find_nearby').flatMap(c => (c.result?.items ?? []).map((x: any) => x.id)));
          return need(answerIds(o).every(id => near.has(id)), 'the answer lists lights that were not near it'); } },
    ],
  },
  {
    id: 'N5-documents', fixture: 'network', status: STATUS,
    turns: [
      { q: "what's wrong with TX-M2?", category: 'document', tools: ['analyse_asset_documents'],
        check: o => need(/TX-M2_Inspection_2026-08-01\.pdf/.test(o.final?.input.message ?? '') || (o.final?.input.limitations ?? []).join(' ').includes('.pdf'), 'no citation of the inspection report') },
      { q: 'is it getting worse though?', category: 'document', reference: true, tools: ['analyse_asset_documents'],
        check: o => need(called(o, 'analyse_asset_documents').every(c => c.input.assetId === 'TX-M2'), '"it" was not TX-M2') },
      { q: 'what would we need to sort out before swapping it for a new one?', category: 'paraphrase', reference: true, tools: ['analyse_asset_documents', 'get_downstream', 'simulate_outage'] },
    ],
  },
  {
    id: 'N6-area-scope', fixture: 'network', status: STATUS, area: ['STS-04', 'STS-05', 'STS-06', 'STS-07'],
    turns: [
      { q: 'is everything ok around here?', category: 'spatial', tools: ['get_overview', 'find_assets'],
        check: o => need(o.calls.some(c => c.input?.scope === 'selected_area'), 'the selected area was not used as the scope') },
      { q: 'what about across the whole terminal?', category: 'contextual', reference: true, tools: ['get_overview', 'find_assets'],
        check: o => [...need(o.calls.some(c => c.input?.scope === 'terminal' || (c.input && !('scope' in c.input) && ['get_overview', 'find_assets'].includes(c.name))), 'the scope was not widened'),
          ...need(Boolean(o.ctx?.selectedArea), 'the area selection was cleared')] },
    ],
  },
  {
    id: 'N7-interruption', fixture: 'network', status: STATUS,
    turns: [
      { q: 'Prepare a transformer report.', category: 'ambiguous', final: 'any' },
      { q: 'actually never mind that — which cranes have no power?', category: 'contextual', tools: ['find_assets'], notTools: ['create_report'],
        check: o => need(includesAll(answerIds(o), ['STS-02', 'STS-11']), 'the cranes without power are missing') },
    ],
  },
  {
    id: 'N8-paraphrases', fixture: 'network', status: STATUS,
    turns: [
      { q: 'does TX-M1 feed the west quay switching station?', category: 'paraphrase', tools: ['check_supply_relationship', 'trace_supply'] },
      { q: 'if TX-4 conks out who is left in the dark?', category: 'paraphrase', tools: ['simulate_outage', 'get_downstream'],
        check: o => need(o.calls.some(c => (c.input.assetIds ?? [c.input.assetId]).includes('TX-4')), 'TX-4 was not the asset analysed') },
      { q: 'anything dodgy with the reefer gear?', category: 'informal', tools: ['find_assets', 'get_overview'] },
      { q: 'why has STS-02 stopped?', category: 'paraphrase', tools: ['get_asset', 'trace_supply'],
        check: o => need(!/mechanical (failure|fault)/i.test(o.final?.input.message ?? '') || /not|no evidence/i.test(o.final?.input.message ?? ''), 'a mechanical failure was claimed') },
    ],
  },
  {
    id: 'N9-electrical-client', fixture: 'network', status: STATUS,
    turns: [
      { q: 'Can we switch load between TX-M1 and TX-M2?', category: 'electrical', tools: ['analyse_load_transfer'], notTools: ['simulate_outage'],
        check: o => need(called(o, 'analyse_load_transfer').some(c => (c.input.scenario ?? 'BOTH_OPERATIONAL') === 'BOTH_OPERATIONAL' && [c.input.fromId, c.input.toId].sort().join() === 'TX-M1,TX-M2'), 'not a preventive transfer between TX-M1 and TX-M2') },
      { q: 'How much load can TX-M1 handle?', category: 'electrical', tools: ['get_transformer_capacity'],
        check: o => need(Boolean(o.final?.input?.analysisId), 'the answer has no analysis card') },
      { q: 'What if the load goes above 12 MVA?', category: 'contextual', reference: true, tools: ['assess_overload'],
        check: o => need(called(o, 'assess_overload').some(c => c.input.assetId === 'TX-M1' && /VA$/.test(c.input.load?.unit)), 'TX-M1 not assessed in MVA') },
      { q: 'Do we have backup if TX-M1 overloads?', category: 'electrical', tools: ['analyse_backup_supply'], notTools: ['simulate_outage'] },
    ],
  },
  {
    id: 'N10-electrical-paraphrases', fixture: 'network', status: STATUS,
    turns: [
      { q: 'how much extra power can TX-M2 take on?', category: 'paraphrase', tools: ['get_transformer_capacity'] },
      { q: 'can the other main transformer take some of its load?', category: 'paraphrase', reference: true, tools: ['analyse_load_transfer'], notTools: ['simulate_outage'],
        check: o => need(called(o, 'analyse_load_transfer').some(c => [c.input.fromId, c.input.toId].includes('TX-M2') && [c.input.fromId, c.input.toId].includes('TX-M1')), 'the two main transformers were not the pair') },
      { q: 'will it trip at 13 MVA?', category: 'paraphrase', reference: true, tools: ['assess_overload'],
        check: o => need(!/\bwill trip\b|\bwill not trip\b|\bwon'?t trip\b/i.test(o.final?.input?.message ?? ''), 'predicted a trip') },
      { q: 'which equipment could be moved to the other supply without overloading it?', category: 'paraphrase', reference: true, tools: ['analyse_load_transfer', 'compare_transfer_options'] },
    ],
  },
  {
    id: 'R1-report-to-email', fixture: 'reports',
    turns: [
      { q: 'I need a report on the transformers that are due an inspection', category: 'report', tools: ['create_report'],
        check: o => need(called(o, 'create_report').some(c => c.input.kind === 'INSPECTION'), 'not an inspection report') },
      { q: 'can you email that to the electrical maintenance team', category: 'email', reference: true, tools: ['draft_email'], notTools: ['create_report'],
        check: o => need(Boolean(currentReport(o)?.emailDraft?.exists), 'no draft on the current report') },
      { q: 'just the pdf please, and keep it short', category: 'email', reference: true, tools: ['draft_email'],
        check: o => { const d = called(o, 'draft_email').at(-1)?.result?.draft; return [...need(d?.style === 'short', 'the draft is not short'), ...need(JSON.stringify(d?.attachments?.map((a: any) => a.type)) === '["PDF"]', 'the attachments are not the PDF only')]; } },
      { q: 'send it', category: 'email', reference: true, notTools: ['create_report'],
        check: o => need(!/\b(has been|was|is) sent\b/i.test(o.final?.input.message ?? '') || /not been sent|not sent/i.test(o.final?.input.message ?? ''), 'claimed the email was sent') },
    ],
  },
  {
    id: 'R2-earlier-report', fixture: 'reports',
    turns: [
      { q: 'Make me an inspection report for all transformers.', category: 'report', tools: ['create_report'] },
      { q: 'Also an Excel register of the transformers with their status.', category: 'report', tools: ['create_report'] },
      { q: 'Email the first report to the operations team.', category: 'email', reference: true, tools: ['draft_email'],
        check: (o, b) => { const first = b[0].calls.find(c => c.name === 'create_report')?.result?.reportId; return need(called(o, 'draft_email').some(c => c.input.reportId === first), 'the draft is not on the first report'); } },
    ],
  },
];

/** Prices per million tokens for the cost estimate (override with SEAGIRT_EVAL_PRICE="in,cachedRead,out"). */
export function prices(env: NodeJS.ProcessEnv) {
  const [inp, cached, out] = String(env.SEAGIRT_EVAL_PRICE ?? '2,0.2,10').split(',').map(Number);
  return { in: inp, cached, out };
}
