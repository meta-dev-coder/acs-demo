/**
 * Ask the Twin DIRECT LOOKUP mode: answers from the same read-only tools when the AI model is unavailable (no provider
 * credit, not configured, provider down, or PI_ASK_MODE=direct).
 *
 * No model and no invented text: the question is mapped to a tool with simple generic rules (what the user asks about:
 * readiness, blockers, coordination, responsibility, waiting, priorities, evidence, drafts, "what is this"); references
 * ("it", "these", "the first one", the screen selection) come from the conversation state; every sentence of the answer
 * is assembled from the tool results. When the question cannot be mapped, it says so and lists what it can answer.
 * Answers are marked `mode: 'direct'` so the panel labels them.
 */
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const ID_RE = /\b([A-Z]{2,4})-(\d{2,4})\b/gi;
const ORD = { first: 0, '1st': 0, second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3, fifth: 4, '5th': 4, last: -1 };
const TONE = { blocker: 'bad', risk: 'warn', unknown: 'info' };

/** The period a question names ("next week" → 7d …), or null (the screen's assessment period applies). */
export function periodOf(q) {
  if (/\b(next|this|coming)\s+week\b|\b7\s*days?\b/i.test(q)) return '7d';
  if (/\b(next|coming)\s+(two|2)\s+weeks?\b|\bfortnight\b/i.test(q)) return '2w';
  if (/\b(next|coming)\s+(four|4)\s+weeks?\b|\bnext month\b/i.test(q)) return '4w';
  if (/\b(next|coming)\s+(six|6)\s+weeks?\b/i.test(q)) return '6w';
  return null;
}
/** A write request (imperative): "approve RL-001", "can you close CL-042", "please send it". Questions about such actions are not. */
const WRITE_RE = /^(?:(?:please|ok|okay|now)[\s,]+)?(?:(?:can|could|would|will) you\s+|go ahead and\s+|i want you to\s+|let's\s+)?(?:please\s+)?(approve|confirm|assign|re-?assign|close|reopen|delete|remove|modify|update|change|edit|send|e-?mail|mark|run|re-?run|execute|validate|accept|reject|set|apply|resolve)\b/;
/** Viewer commands on the model (Phase 5.3). */
const VIEW_RE = /^(please\s+)?(isolate|zoom (in|to|into)|focus on (the )?(first|second|third|last|\d)|fly to|show (me )?(the )?surrounding|restore (the )?(complete |whole |full |original )?(model|building|floor|view)|show (me )?the (complete|whole|full) (floor|model|building)|clear (the )?(highlight|selection)|reset (the )?(model|view|highlight)|(highlight|show( me)?) (only )?(those|these|them)( elements| ones| devices| items)?\s*\.?$|show only (those|these)\b|highlight the (devices|elements|equipment) with confirmed)/;
/** Follow-up filters on an earlier result (Phase 5.3). */
const REFINE_RE = /^filter (to|by|on|for) |\b(which|what|how many) of (these|those|them)\b|^which (ones )?(have|has|lack|are missing|do not have|don't have)\b.*\b(missing|no|without|lack\w*|not)\b|^(only|just) (show |keep )?(the )?[\w-]+ ones\b|^(exclude|hide|without) (level|floor|storey|the)\b|^(show|keep) only (the )?(?!those|these)[\w-]+|^(sort|order) (them|these|those)\b|^(show |list )?(me )?(only )?the first (\d+|two|three|four|five|ten)\b(?! (one|finding|document|element)$)|^what about the [\w-]+ model\b|^show only the elements with renderable geometry|^(hide|exclude) the (passed|cleared|accepted|completed)\b/;
/** Report intents (Phase 5.4). `report`: the conversation has an active report ("it", "this report" refer to it). */
const DISC_WORDS = { electrical: 'Electrical', mechanical: 'Mechanical', hvac: 'HVAC', plumbing: 'Plumbing', structural: 'Structural', architectural: 'Architecture', architecture: 'Architecture', fire: 'Fire Protection' };
const SECTION_WORDS = [[/coordination reviews?|clash reviews?/, 'coordinationReviews'], [/coordination findings?|clashes/, 'coordinationFindings'], [/upcoming (deliverables|deliveries|submissions)/, 'upcomingDeliverables'], [/model (quality )?findings?/, 'modelFindings'],
  [/forecast|late deliveries/, 'forecastLate'], [/equipment (gaps?|completeness)/, 'equipmentGaps'], [/validation/, 'validationSummary'], [/outstanding reviews?|document reviews?/, 'outstandingReviews'], [/information (dependencies|exchanges?)/, 'informationDependencies'],
  [/agenda/, 'meetingAgenda'], [/changes|comparison|what changed/, 'changesSinceSnapshot'], [/prerequisites?/, 'outstandingPrerequisites'], [/by discipline/, 'readinessByDiscipline'], [/overdue/, 'overdueDeliverables']];
export function reportIntentOf(s, report = false) {
  if (/\bcompar\w*\b.*\b(last week|previous week|previous (assessment|snapshot|report)|last (assessment|snapshot|report))\b/.test(s)) return 'report_history';
  if (/\b(what|which) .*\bchanged since\b|\bchanges since (the )?(last|previous)\b|\bcompared? (to|with) (last week|the previous|the last)\b|\bsince (the )?(last|previous) (assessment|snapshot|report|week)\b/.test(s)) return 'report_history';
  if (/\bcapture (the )?(current )?(readiness|assessment|snapshot)\b|\btake a (readiness )?snapshot\b/.test(s)) return 'report_capture';
  if (/\b(my|previous|generated|recent|earlier|past) reports\b|\breport (history|library)\b|\blist (the |my )?reports\b/.test(s)) return 'report_list';
  if (/\b(prepare|generate|create|make|produce|build|give me|write)\b.{0,40}\b(report|agenda|summary report)\b/.test(s) && !/\bthis report\b/.test(s)) return 'report_generate';
  if (report && /\bexport\b|\b(as|in|to) (a )?(pdf|excel|xlsx|spreadsheet|word|docx)\b|\b(pdf|excel|word) (version|copy|file)\b/.test(s)) return 'report_export';
  if (report && (/^(please )?(send|e-?mail|share|distribute) (it|this|the report|this report)\b/.test(s) || /\bsend (it|this|the report) (to|by)\b/.test(s))) return 'report_send';
  if (report && /\b(draft|write|prepare|compose)\b.*\b(email|e-mail|message|invitation|invite)\b/.test(s) && /\b(report|it|this|agenda|meeting|attached|attach|distribution|management|escalation)\b/.test(s)) return 'report_draft';
  if (report && (/^(please )?(include|add|remove|drop|exclude|filter|limit|restrict|only|make|change|shorten|rename|use|set|focus)\b/.test(s) || /\bshorter\b|\bmore concise\b|\bfor management\b|\bmanagement version\b/.test(s))
    && /\b(only|electrical|mechanical|hvac|plumbing|structural|architectur\w*|fire|summary|shorter|concise|management|title|sections?|appendix|evidence|weeks?|horizon|level|floor|reviews?|findings?|deliverables?|deliveries|forecast|agenda|changes|comparison|equipment|validation|prerequisites?|overdue)\b/.test(s)) return 'report_revise';
  return null;
}
/** A revision request in words → revise_report input (only what was understood; nothing guessed). */
export function parseReportChange(s) {
  const out = {};
  const only = /\b(?:only|just|limit (?:it )?to|restrict (?:it )?to|include only|filter (?:it )?(?:to|by))\b(.{0,80})/.exec(s);
  if (only && !/\b(add|include) (the )?\w+ (reviews?|findings?)\b/.test(s.replace(/include only/, ''))) { const d = Object.entries(DISC_WORDS).filter(([w]) => new RegExp(`\\b${w}\\b`).test(only[1])).map(([, v]) => v); if (d.length) out.disciplines = [...new Set(d)]; }
  const lv = /\b(?:level|floor)[\s_]?0?(\d{1,2})\b/.exec(s); if (lv && /\b(only|limit|restrict|filter|focus)\b/.test(s)) out.storey = `Level_${lv[1].padStart(2, '0')}`;
  const p = periodOf(s); if (p) out.period = p;
  const add = /\b(?:add|include|with)\b(?! only)(.{0,80})/.exec(s); if (add && !out.disciplines) { const secs = SECTION_WORDS.filter(([re]) => re.test(add[1])).map(([, id]) => id); if (secs.length) out.add_sections = secs; }
  const rem = /\b(?:remove|drop|exclude|without)\b(.{0,80})/.exec(s);
  if (rem) { if (/evidence|appendix/.test(rem[1])) out.include_evidence = false; const secs = SECTION_WORDS.filter(([re]) => re.test(rem[1])).map(([, id]) => id); if (secs.length) out.remove_sections = secs; }
  if (/\bshorter\b|\bshorten\b|\bmore concise\b|\bshort summary\b|\bbrief(er)?\b/.test(s)) out.summary_length = 'short';
  if (/\bfor management\b|\bmanagement (version|audience)\b|\bsuitable for management\b/.test(s)) out.audience = 'management';
  const t = /\b(?:rename (?:it )?to|change the title to|call it)\s+["“']?([^"”']{3,120})["”']?$/.exec(s); if (t) out.title = t[1].trim();
  return out;
}
/** What the question asks for (generic intents, first match wins). */
export function intentOf(q, { element = false, skipVisual = false, report = false } = {}) {
  const s = q.toLowerCase().trim();
  // Phase 5.4: reports, exports, drafts with a report, readiness history (before the write rule: "export it", "send it" have their own answers)
  const r = reportIntentOf(s, report);
  if (r) return r;
  // Phase 5.3: viewer commands and follow-up filters on an earlier visual result (checked before the write rule: "clear the highlighting" is not a write)
  if (/^open (the )?(first|second|third|last|\d+(st|nd|rd|th)?)\b/.test(s)) return 'describe';
  if (/\bwaiting (for|on) (the )?(electrical|mechanical|hvac|structural|architectural|plumbing|fire)\b.*\b(information|input|data)\b|\bwhy is the \w+ (team|designer|engineer) waiting\b/.test(s)) return 'waiting_why';
  if (/\b(which|what) relationships? (are|is) (confirmed|unconfirmed|validated)|\bevidence for the (unconfirmed|confirmed|suggested) relationship|\bcould (potentially )?be affected\b|\bpotentially affected\b/.test(s)) return 'dependencies';
  if (/\brequires? (immediate )?attention|\burgent\b/.test(s) && /\b(documents?|deliverables?|submissions?|drawings?)\b/.test(s)) return 'delivery';
  if (/\breviews?\b.*\b(outstanding|pending|open|awaiting)\b|\b(outstanding|pending) reviews?\b|\b(delivery|document|submission) timeline\b/.test(s)) return 'delivery';
  if (!skipVisual && VIEW_RE.test(s)) return 'view';
  if (/^(show|list|display|what are) (me )?(its|the element'?s?|this element'?s?|their) propert(y|ies)|\b(its|this element'?s?) (nominal|rated|properties|property)\b|^what is the [\w ]{2,40} of (this|it|that)( element| one| board| device)?\??$/.test(s)) return 'inspect';
  if (!skipVisual && REFINE_RE.test(s)) return 'refine';
  if (WRITE_RE.test(s) && !/^(?:can|could) you\s+(?:draft|prepare|write)\b/.test(s)) return 'unsupported';
  if (/^(please\s+)?(show|locate|find|highlight|display|where are)\b/.test(s) && CLASS_WORDS.some(([re]) => re.test(s)) && !/\b(intersections?|clash\w*|findings?|activit\w*|deliverables?|schedules?|equipment|devices?)\b/.test(s)) return 'model';
  if (/^(investigate|look into|drill into|examine)\b/.test(s)) return 'describe';
  if (/\bmodel context\b|\brelevant model\b/.test(s) || /\b(show|highlight)\b.*\b[a-z]{2,4}-\d{2,4}\b.*\bon the model\b/.test(s)) return 'activity_model';
  if (/^(show|give me|list)?\s*(more|the next page|next page|more results|the rest)\b|\b(show|see) more\b|\bnext page\b/.test(s)) return 'more';
  if (/\b(draft|write|prepare|compose)\b.*\b(email|e-mail|message|request|reminder|letter)\b|\bdraft\b/.test(s)) return 'draft';
  if (/\b(escalate|escalation)\b/.test(s) && !/\b[A-Z]{2,4}-\d{2,4}\b/i.test(s) && !/\b(it|this|them|these)\b/.test(s)) return 'governance';
  if (/\bwho\b.*\b(responsible|owns?|owner|review|provide|accountable|escalat)|\bresponsib|\bowner\b/.test(s) && !/\bwho approved\b|\bunconfirmed\b/.test(s)) return 'responsible';
  if (/\bwho\b.*\b(receives?|gets?)\b/.test(s)) return 'responsible';
  if (/\b(teams?|who)\b.*\bwaiting on me\b|\bwaiting on me\b|\bwho is waiting\b|\bdepend(s|ing)? on me\b/.test(s)) return 'waiting_on_me';
  if (/\bwaiting for\b|\bwaiting on\b|\bmissing (inputs?|information)\b/.test(s)) return 'waiting_for_others';
  if (/^(can|could|may|shall) we (start|begin|install|proceed|go ahead)|^is .* ready\b|^are .* ready\b/.test(s)) return 'readiness';
  if (/\b(documents?|drawings?|submissions?)\b.*\b(awaiting|under|pending|waiting for|in) review\b|\b(documents?|drawings?)\b.*\b(submitted|accepted|approved|returned|rejected|overdue)\b/.test(s)) return 'delivery';
  if (/\b(connected to|connects to|feeds|fed from|upstream of|downstream of|served by|serves)\b/.test(s) && /\b(pipes?|ducts?|cables?|pumps?|boards?|fans?|terminals?|elements?|equipment|devices?)\b/.test(s)) return 'topology';
  if (/\b(what|which) (size|rating|capacity|diameter|cable size|duct size|pipe size)\b.*\bshould\b|\bshould\b.*\b(use|be sized|size|be rated)\b|\b(design|engineering) (calculation|judgement|check)\b|\bcalculate the (load|size|capacity)\b/.test(s)) return 'engineering';
  if (/^(which|what) (documents?|files?|drawings?|specifications?)\b.*\b(mention|say|contain|refer|talk|about|discuss)|^(search|find)\b.*\b(documents?|files?)\b|^what (does|do) (?!(the |our )?(requirements?|rules?|schedules?)\b)(the |our )?[\w -]{2,40}\b(say|require|state|specify)\b/.test(s) && !/\b(schedules?|register)\b.*\b(say|state)\b.*\b[a-z]{1,4}-?\d/.test(s)) return 'documents';
  if (/^(tell me about|describe|open|show me|summari[sz]e) (the )?[\w .-]*\b(specification|spec|document|drawing|schedule|register|standard|matrix|plan)\b(?!s)/.test(s) && !/\b(equipment|delivery|deliverable)\b/.test(s)) return 'document';
  if (/\b(data quality|how reliable|trustworth|can i trust|simulated|synthetic|provenance|real data|demonstration data|unconfirmed (responsibilit|relationship)|ai.suggested|pending validation)/.test(s) || /\b(responsibilit\w*|relationships?|dependenc\w*)\b.*\bunconfirmed\b/.test(s)) return 'quality';
  if (/\b(model|quality|audit) findings?\b|\bunresolved quality\b/.test(s)) return 'model_findings';
  if (/\b(procedures?|escalation (route|path|procedure|rules?)|who approved|approved by|who (needs to|must|should|can|has to) approve|decisions?|perspectives?|personas?|project roles|roles (are|in) (the|this) project)\b/.test(s) && !/\bwaiting\b/.test(s)) return 'governance';
  if (/\b(versions?|stale|out of date|outdated|newer|superseded model|what changed|changes? (in|between|since)|changed since)\b|\bha(s|ve) .* changed\b/.test(s) && !/\b(readiness|ready|blocked|status)\b|\brule version\b|\bversion of the rule\b|\b(this|the) validation\b/.test(s)) return 'versions';
  if (/\b(evidence|source|sources|proof|where does .* come from)\b/.test(s) && !/\b(document|documents|spec|specification)s?\b/.test(s)) return 'evidence';
  if (element && /\bwhat is (this|it|that)\b|\bthis element\b/.test(s)) return 'element';
  if (/\b(requirements?|clauses?|shall|mandatory statements?)\b/.test(s) && !/\b(fail(s|ed|ing)?|pass(es|ed)?|results?|elements?|compliant|compliance|run)\b/.test(s)) return 'requirements';
  if (/\b(affected|failed|failing) elements?\b|\bwhich elements\b.*\bfail|\b(actual|expected) (and (actual|expected) )?values?\b|\brule version\b|\bversion of the rule\b|\b(this|the) validation\b/.test(s)) return 'validation';
  if (/\bcould not be (highlighted|shown)|\bcannot be (highlighted|shown)|\bnot (been )?highlighted\b/.test(s)) return 'not_shown';
  if (/\b(information )?completeness\b|\bcompare (the )?schedule|\bschedule (and|vs\.?|versus) (the )?model\b/.test(s)) return 'equipment';
  if (/\brl-\d+/.test(s) || /\b(rules?|checks?|validation|validated|validate|check results?|fail(s|ed|ing)?|failures?|compliance|compliant|non-?compliant|run history|pass(ed|es)? the)\b/.test(s)) return 'validation';
  if (/\b(requirements?|clauses?)\b/.test(s)) return 'requirements';
  if (/\b(hvac|mechanical|electrical)? ?devices?\b.*\b(ratings?|missing|properties|values?)\b|\btechnical properties\b|\bproperties (are )?available\b/.test(s)) return 'equipment';
  if (/\b(equipment|schedules?\b.*\b(value|row|say)|air handling|ahu|fcu|fan coil|pumps?|fans?|chillers?|boilers?|airflow|motor output|electrical input|input power|load schedule)\b/.test(s) || /\b(total|sum|combined|add up)\b.*\b(power|airflow|load|weight|kw)\b/.test(s)) return 'equipment';
  if (/\b(midp|tidp|deliverables?|submissions?|submitted|submit|accepted|acceptance|information delivery|exchanges?|acknowledg\w*|superseded)\b/.test(s)) return 'delivery';
  if (/\b(depend(s|ency|encies|ent)?|upstream|downstream|predecessors?|successors?|knock-?on|chain)\b|\b(affected|impacted)\b.*\b(if|when)\b.*\b(slips?|late|delayed|moves?)\b/.test(s)) return 'dependencies';
  if (/\b(how many|count|number of)\b/.test(s) && !/\b(activit|finding|deliverable|requirement|rule|document)/.test(s) || /\b(ifc|storeys?|elements? (in|of|on|without|with|missing))\b/.test(s) || /\b(have|has|with|without) no\b.*\bpropert(y|ies)\b|\bpropert(y|ies)\b.*\b(missing|without)\b|\bmissing\b.*\bpropert(y|ies)\b/.test(s)) return 'model';
  if (/\b(documents?|drawings?|specifications?|spec\b|pdfs?|files?|says?|mentions?|find\b.*\bin the)\b/.test(s)) return 'documents';
  if (/\b(clash|clashes|intersection|intersections|coordinat\w*|collision|findings?)\b/.test(s)) return 'coordination';
  if (/\b(focus|priorit\w*|work on|my (work|tasks|items)|to do|todo|today)\b/.test(s)) return 'priorities';
  if (/\b(block|blocked|blocking|blocker|blockers|ready|readiness|start|starting|stopping|stop|going ahead|intervention|at risk|delay|proceed|why|forecast|late|in trouble|problems?)\b|\bhold(s|ing)?\b.*\bup\b/.test(s)) return 'readiness';
  if (/\b(what is|tell me about|status of|show me|details of)\b|^(and |so )?(what|how) about\b/.test(s)) return 'describe';
  return 'unknown';
}

/** IFC classes named in ordinary words (generic, not project-specific). */
const CLASS_WORDS = [[/\belement assembl(y|ies)\b/, 'IfcElementAssembly'], [/\bopenings?\b/, 'IfcOpeningElement'], [/\bfootings?\b/, 'IfcFooting'],[/\b(electrical )?distribution boards?|switchboards?|electrical panels?\b/, 'IfcElectricDistributionBoard'], [/\bcable trays?|cable carriers?\b/, 'IfcCableCarrierSegment'], [/\b(socket )?outlets?\b/, 'IfcOutlet'], [/\bducts?\b(?! fitting)/, 'IfcDuctSegment'], [/\bpipes?\b(?! fitting)/, 'IfcPipeSegment'], [/\bwalls?\b/, 'IfcWall'], [/\bdoors?\b/, 'IfcDoor'],
  [/\bwindows?\b/, 'IfcWindow'], [/\bslabs?|floors? slabs?\b/, 'IfcSlab'], [/\bcolumns?\b/, 'IfcColumn'], [/\bbeams?\b/, 'IfcBeam'], [/\bair terminals?|diffusers?\b/, 'IfcAirTerminal'], [/\bdampers?\b/, 'IfcDamper'],
  [/\bstairs?\b/, 'IfcStair'], [/\bspaces?|rooms?\b/, 'IfcSpace'], [/\blight(ing)? fixtures?|luminaires?|lights\b/, 'IfcLightFixture'], [/\bpumps?\b/, 'IfcPump'], [/\bfans?\b/, 'IfcFan'], [/\bsanitary|toilets?|wcs?\b/, 'IfcSanitaryTerminal']];
const PROPERTY_WORDS = [[/electrical input|input power|electrical power|power (demand|load)|\bload\b/, 'electrical_input_power'], [/motor (output|power)/, 'motor_output_power'], [/airflow|air flow/, 'airflow'], [/\bweight\b/, 'weight'], [/\bcurrent\b|\bflc\b/, 'current']];
const levelOf = q => { const m = /\b(?:level|floor|storey)\s*_?0*(\d{1,2})\b|\b(ground|first|second|third|fourth|fifth)\s+(?:floor|level)\b/i.exec(q); return m ? `Level ${m[1] ?? { ground: 0, first: 1, second: 2, third: 3, fourth: 4, fifth: 5 }[m[2].toLowerCase()]}` : null; };
/** Content words of a question (for a document search). */
const keywords = q => q.toLowerCase().replace(/[?!.,;:"'()]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !/^(what|which|where|when|does|do|did|the|and|for|with|from|about|say|says|said|any|are|is|was|were|there|this|that|these|those|document|documents|documentation|file|files|find|show|tell|me|our|project|in|of|on|to|a|an|it|its|mention|mentions|specification|specifications|spec|written|state|states|talk|talks|discuss|discusses|cover|covers|search|where|anything|something)$/.test(w)).join(' ');

export function createDirectAnswerer({ tools }) {
  return async function answer({ question, conversation, context, toolCtx }) {
    const calls = []; const actions = []; const entitiesSeen = new Map(); const sources = []; const components = [];
    let refN = 0, actN = 0, compN = 0;
    const kindCache = new Map();
    const run = async (name, input, ctx = toolCtx) => {
      const out = await tools.run(name, input, ctx);
      const ref = `R${++refN}`;
      calls.push({ ref, tool: name, input, ok: out.ok, ms: 0, error: out.ok ? null : out.error, entities: (out.entities ?? []).map(e => e.id) });
      if (out.ok) {
        for (const e of out.entities ?? []) if (e?.id) entitiesSeen.set(e.id, e);
        for (const ev of out.evidence ?? []) sources.push({ ref, ...ev });
        for (const a of out.actions ?? []) actions.push({ ...a, id: `A${++actN}` });
        for (const c of out.components ?? []) components.push({ ...c, id: `V${++compN}`, ref });
      }
      return out;
    };
    const q = String(question);
    let intent = intentOf(q, { element: Boolean(context.screen?.element), report: Boolean(conversation.activeReport) });
    // the conversation decides what a context-free follow-up is about ("show me the affected elements", "what property is missing")
    const focusKinds = new Set([...conversation.focus, ...(conversation.resultSets[0]?.ids ?? [])].map(id => conversation.entities.find(e => e.id === id)?.kind).filter(Boolean));
    if (intent === 'validation' && !/\b[a-z]{2,4}-\d{2,4}\b|\brules?\b|\bvalidation\b|\brequirements?\b/i.test(q) && !focusKinds.has('rule') && (focusKinds.has('issue') || focusKinds.has('auditFinding'))) intent = 'coordination';
    if (intent === 'model' && focusKinds.has('rule') && !/\b(how many|count|ifc|storey|level|floor|model)\b/i.test(q)) intent = 'validation';
    const period = periodOf(q);
    const ctxFor = p => { if (!p) return toolCtx; const u = new URL(toolCtx.url); u.searchParams.set('period', p); u.searchParams.delete('start'); u.searchParams.delete('end'); return { ...toolCtx, url: u }; };

    // ---- what the question refers to: explicit ids > "the first one" > "these/them" > "it/this" > screen selection
    const ids = [...q.matchAll(ID_RE)].map(m => `${m[1].toUpperCase()}-${m[2]}`);
    const set = conversation.resultSets[0]?.ids ?? [];
    const ord = /\b(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|last)\b(?: one)?/i.exec(q)?.[1]?.toLowerCase();
    let refs = ids.length ? ids
      : ord && set.length ? [ORD[ord] === -1 ? set.at(-1) : set[ORD[ord]]].filter(Boolean)
        : /\b(these|those|them|they|their)\b/i.test(q) && set.length ? set
          : /\b(it|this|that|its|this one)\b/i.test(q) && (conversation.focus.length || context.screen?.selected) ? (conversation.focus.length && !context.screen?.changed ? conversation.focus : [context.screen?.selected?.id ?? conversation.focus[0]]).filter(Boolean)
            : [];
    const kindOf = id => entitiesSeen.get(id)?.kind ?? conversation.entities.find(e => e.id === id)?.kind ?? (context.screen?.selected?.id === id ? context.screen.selected.kind : null);
    const fromState = () => (conversation.focus.length ? conversation.focus : context.screen?.selected ? [context.screen.selected.id] : []);

    /** Resolve the entity a question names in words; → { id, kind } | { choices } | null */
    const resolve = async kinds => {
      const s = await run('search_project', { query: clip(q.replace(/[?!.]/g, ''), 200), kinds, limit: 6 });
      const c = s.ok ? s.result.candidates : [];
      if (!c.length || c[0].coverage < 0.5) return null;
      if (s.result.ambiguous) return { choices: c.filter(x => x.score >= c[0].score * 0.85).slice(0, 5) };
      return c[0];
    };

    const base0 = { headline: '', summary: '', facts: [], items: [], table: null, kpis: [], next_action: null, choices: [], missing: null, follow_ups: [], focus: [], result_set: null, presentation: 'short', tone: 'neutral' };
    const base = base0;
    let a = { ...base };
    const describeActivity = async (id, onlyCoordination = false) => {
      const inv = await run('investigate_activity', { activity_id: id });
      if (!inv.ok) return null;
      const x = inv.result.activity, pre = inv.result.prerequisites.filter(p => ['blocker', 'risk', 'unknown'].includes(p.classification) && (!onlyCoordination || p.kind === 'issue'));
      const blockers = pre.filter(p => p.classification === 'blocker'), others = pre.filter(p => p.classification !== 'blocker');
      return { ...base, presentation: 'status', tone: x.status === 'BLOCKED' ? 'bad' : x.status === 'AT_RISK' ? 'warn' : x.status === 'PASSES' ? 'ok' : 'info',
        headline: `${x.id} ${({ BLOCKED: 'is blocked', AT_RISK: 'is at risk', PASSES: 'is ready', INSUFFICIENT_EVIDENCE: 'has insufficient evidence' })[x.status] ?? x.status}`,
        summary: clip(x.explanation, 400),
        facts: [['Activity', `${x.id} · ${x.name}`], ['Planned', `${x.plannedStart}${x.plannedFinish ? ` → ${x.plannedFinish}` : ''}`], ['Owner', x.owner], ['Assessment date', inv.result.assessmentDate],
          ['Outstanding', `${blockers.length} blocking${others.length ? `, ${others.length} at risk or unknown` : ''}`], ['Potential impact', inv.result.potentialImpact.successors.length ? `${inv.result.potentialImpact.successors.map(s => s.id).join(', ')} (no delay is calculated)` : null]]
          .filter(([, v]) => v).map(([label, value]) => ({ label, value: clip(value, 300) })),
        items: [...blockers, ...others].slice(0, 12).map(p => ({ id: p.id, title: clip(`${p.title}`, 140), tone: TONE[p.classification] ?? null,
          detail: clip([`${p.classification === 'blocker' ? 'Blocking' : p.classification === 'risk' ? 'At risk' : p.classification} (${p.gate})`, p.coordinationReview ? `review: ${p.coordinationReview}${p.classification === 'blocker' ? ' — mandatory review outstanding, not a confirmed clash' : ''}` : null,
            p.condition ?? p.why, p.recovery ? `recovery: ${p.recovery}` : 'no committed recovery date', p.owner ? `owner: ${p.owner}` : null, p.evidence].filter(Boolean).join(' · '), 300) })),
        next_action: clip(x.recommendedAction, 300) || null, focus: [x.id], result_set: { label: `${onlyCoordination ? 'coordination prerequisites' : 'outstanding prerequisites'} of ${x.id}`, ids: [...blockers, ...others].map(p => p.id) } };
    };

    const sets = conversation.visualSets ?? [];
    /** Deterministic filters a follow-up names ("on Level 2", "missing nominal current", "the first three", "only the electrical ones"). */
    function parseRefine() {
      const s = q.toLowerCase();
      const base = [...sets].reverse()[0];
      const input = {};
      const lvl = levelOf(q); if (lvl) input[/\b(exclude|not on|except|without|hide)\b/.test(s) ? 'exclude_storey' : 'storey'] = lvl;
      const prop = /\b(?:missing|without|no|lacking|with no)\s+(?:an?\s+|the\s+)?([a-z][a-z ]{2,40}?)(?:\?|$|\s+(?:value|property|values))/i.exec(q);
      if (prop && base?.kind === 'elements') input.property = { name: prop[1].trim(), condition: 'missing' };
      const zero = /\b(stated as|equal to|is) (0|zero)\b/.exec(s); if (zero && prop) input.property.condition = 'zero';
      if (/renderable geometry|with geometry/.test(s)) input.geometry_only = true;
      const first = /\bfirst (\d+|two|three|four|five|ten)\b/.exec(s); if (first) input.first = Number(first[1]) || { two: 2, three: 3, four: 4, five: 5, ten: 10 }[first[1]];
      const sort = /\b(?:sort|order)(?:ed)? (?:them |these |those )?by (planned start|start date|date|name|storey|floor|due date|status)/.exec(s); if (sort) input.sort_by = { 'planned start': 'plannedStart', 'start date': 'plannedStart', date: base?.kind === 'records' ? 'dueDate' : 'name', name: 'name', storey: 'storey', floor: 'storey', 'due date': 'dueDate', status: 'status' }[sort[1]];
      const disc = /\b(electrical|mechanical|hvac|plumbing|structural|architectural|fire)\b/.exec(s)?.[1];
      if (disc && base?.kind === 'elements') input.model = disc === 'architectural' ? 'architect' : disc === 'structural' ? 'struct' : disc;
      else if (disc && base?.kind === 'records') input.field = { name: Object.keys(base.items[0]?.f ?? {}).find(k => /discipline|disciplines|category/.test(k)) ?? 'discipline', op: 'contains', value: disc };
      const status = /\b(overdue|late|blocked|at risk|confirmed|unconfirmed|passed|failed|outstanding|unreviewed)\b/.exec(s)?.[1];
      if (status && base?.kind === 'records' && !input.field) { const key = Object.keys(base.items[0]?.f ?? {}).find(k => /status|progress|state|review|classification/.test(k)); if (key) input.field = { name: key, op: /^(hide|exclude)/.test(s) ? 'not' : 'contains', value: { overdue: 'late', 'at risk': 'at_risk', outstanding: 'review', unreviewed: 'unreviewed' }[status] ?? status }; }
      if (/^(hide|exclude) the (passed|cleared|accepted|completed)/.test(s) && base?.kind === 'records') { const key = Object.keys(base.items[0]?.f ?? {}).find(k => /status|progress|state/.test(k)); if (key) input.field = { name: key, op: 'not', value: /passed/.test(s) ? 'pass' : /accepted|completed/.test(s) ? 'complete' : 'cleared' }; }
      return { input, base };
    }
    const refineInput = intent === 'refine' ? parseRefine() : null;
    if (intent === 'refine' && !Object.keys(refineInput.input).length) intent = intentOf(q, { element: Boolean(context.screen?.element), skipVisual: true });
    if (intent === 'activity_model' && refs.length && ['issue', 'auditFinding', 'deliverable', 'requirement', 'rule', 'equipment'].includes(await kindOfRef(refs[0]))) intent = 'describe';
    if (intent === 'draft' && !refs.length && [...sets].reverse().some(x => x.kind === 'records' && x.items.some(i => i.f?.deliverable)) && ![...conversation.focus].some(id => ['activity', 'issue', 'deliverable', 'designInput', 'review'].includes(conversation.entities.find(e => e.id === id)?.kind))) intent = 'draft_eq';
    // a viewer command with no earlier selection still answers (model_view says there is nothing to act on); a filter falls back
    if (intent === 'refine' && !sets.length) intent = intentOf(q, { skipVisual: true });
    if (intent.startsWith('report_')) {
      const ql = q.toLowerCase();
      const fileLine = c => (c?.files?.length ? ` Files: ${c.files.map(x => x.format.toUpperCase()).join(', ')}.` : '');
      const reportAnswer = (r, headline, extra = '') => {
        const c = (r.components ?? []).find(x => x.type === 'report_card');
        return r.ok ? { ...base, presentation: 'status', tone: 'info', headline, summary: clip(`${r.result.executiveSummary?.text ?? ''}${extra ? ` ${extra}` : ''}${fileLine(c)}`, 1400), components: r.components ?? [], noComponents: false,
          follow_ups: ['Include only electrical and mechanical', 'Make the summary shorter', 'Export it as PDF and Excel', 'Draft an email with this report'] } : failed('report', r);
      };
      if (intent === 'report_generate') {
        const formats = [/\bpdf\b/.test(ql) && 'pdf', /\b(excel|xlsx|spreadsheet)\b/.test(ql) && 'xlsx', /\b(word|docx)\b/.test(ql) && 'docx'].filter(Boolean);
        const ch = parseReportChange(ql);
        const r = await run('generate_report', { words: clip(q, 300), ...(ch.disciplines ? { disciplines: ch.disciplines } : {}), ...(ch.period ? { period: ch.period } : {}), ...(ch.storey ? { storey: ch.storey } : {}), ...(ch.audience ? { audience: ch.audience } : {}), ...(formats.length ? { formats } : {}) });
        a = reportAnswer(r, r.ok ? `${r.result.title} generated (revision ${r.result.revision})` : '', r.ok ? `Deterministic report: every figure comes from the platform's engines (${r.result.sections.length} sections, ${r.result.actionRegister} proposed actions, ${r.result.evidence} evidence references).` : '');
      } else if (intent === 'report_revise') {
        const ch = parseReportChange(ql);
        if (!Object.keys(ch).length) a = { ...base, presentation: 'clarify', tone: 'info', headline: 'Which change should the report get?', summary: 'In direct lookup mode these revisions are understood: "include only electrical and mechanical", "add coordination reviews", "remove the evidence appendix", "make the summary shorter", "make it suitable for management", "only the next two weeks", "only Level 2". Narrative edits are made in the report preview.' };
        else { const r = await run('revise_report', ch); a = reportAnswer(r, r.ok ? `Revision ${r.result.revision} of ${r.result.title}` : '', r.ok ? `Change: ${r.result.revisionReason}.` : ''); }
      } else if (intent === 'report_export') {
        const formats = [/\bpdf\b/.test(ql) && 'pdf', /\b(excel|xlsx|spreadsheet)\b/.test(ql) && 'xlsx', /\b(word|docx)\b/.test(ql) && 'docx'].filter(Boolean);
        const r = await run('export_report', { formats: formats.length ? formats : ['pdf'] });
        a = r.ok ? { ...base, presentation: 'status', tone: 'info', headline: `Exported: ${r.result.files.map(x => x.format.toUpperCase()).join(', ')}`, summary: `${r.result.files.map(x => `${x.fileName} (${Math.round(x.bytes / 1024)} KB)`).join('; ')}. Revision ${r.result.revision}.`, components: r.components ?? [] } : failed('export_report', r);
      } else if (intent === 'report_send' || intent === 'report_draft') {
        const type = /\bagenda\b/.test(ql) ? 'agenda' : /\b(invitation|invite|meeting)\b/.test(ql) ? 'meeting_invitation' : /\bescalat/.test(ql) ? 'management_escalation' : /\bcoordination review\b/.test(ql) ? 'coordination_review' : 'report_distribution';
        const toRole = /\b(bim )?coordinator\b/.test(ql) ? 'bim-coordinator' : /\bbim manager\b/.test(ql) ? 'bim-manager' : /\binformation manager\b/.test(ql) ? 'information-manager' : /\bdocument controller\b/.test(ql) ? 'document-controller' : /\b(design )?engineers?\b/.test(ql) ? 'design-engineer' : /\bmodell?ers?\b/.test(ql) ? 'bim-modeller' : /\b(project manager|management|pm)\b/.test(ql) ? 'project-manager' : null;
        const r = await run('draft_communication', { type, ...(toRole ? { to_role: toRole } : {}) });
        a = r.ok ? { ...base, presentation: 'status', tone: 'info', headline: intent === 'report_send' ? 'Draft prepared: not sent' : `${r.result.type} drafted (not sent)`,
          summary: `${intent === 'report_send' ? 'Ask the Twin does not send email. ' : ''}${r.result.subject}. ${r.result.recipientNote} Attached: ${r.result.attachments.join(', ') || 'no file'}. Open the draft to check it, then send it from your Gmail (you confirm the recipients first), copy it, or download it as .eml.`, components: r.components ?? [] } : failed('draft_communication', r);
      } else if (intent === 'report_capture') {
        const r = await run('readiness_history', { view: 'capture' });
        a = r.ok ? { ...base, presentation: 'status', tone: 'info', headline: r.result.duplicate ? 'Nothing new to capture' : `Readiness snapshot ${r.result.id} captured`, summary: `${r.result.note} Assessment date ${r.result.assessmentDate}; captured ${String(r.result.capturedAt).slice(0, 16).replace('T', ' ')} UTC.` } : failed('readiness_history', r);
      } else if (intent === 'report_history') {
        const r = await run('readiness_history', { view: 'compare' });
        const x = r.result;
        a = !r.ok ? failed('readiness_history', r) : !x.available ? { ...base, presentation: 'missing', tone: 'info', headline: 'No comparable previous assessment is available.', summary: `${x.note ?? ''}${x.incompatibleEarlier ? ` ${x.incompatibleEarlier} earlier snapshot(s) used other rules or scope.` : ''} Snapshots are captured when a readiness report is generated or on request; no earlier values are estimated.`.trim(),
          missing: { known: 'The current assessment.', missing: 'An earlier comparable snapshot.', checked: 'readiness snapshots of this project', needed: 'A snapshot captured earlier (it builds up from now on).' } }
          : { ...base, presentation: 'status', tone: x.newlyBlocked.length ? 'bad' : 'info', headline: `Since ${String(x.previous.capturedAt).slice(0, 10)}: ${x.newlyBlocked.length} newly blocked, ${x.newlyAtRisk.length} newly at risk, ${x.becameReady.length} became ready`, summary: clip(x.differences.join(' '), 600),
            items: [...x.newlyBlocked.map(t => ({ id: t.id, title: `${t.id} ${t.name}`, detail: `${t.from} → ${t.to}` })), ...x.newlyAtRisk.map(t => ({ id: t.id, title: `${t.id} ${t.name}`, detail: `${t.from} → ${t.to}` })), ...x.becameReady.map(t => ({ id: t.id, title: `${t.id} ${t.name}`, detail: `${t.from} → ${t.to}` }))].slice(0, 20), components: r.components ?? [] };
      } else if (intent === 'report_list') {
        const r = await run('list_reports', {});
        a = r.ok ? { ...base, presentation: 'status', tone: 'info', headline: `${r.result.total} generated report${r.result.total === 1 ? '' : 's'}`, summary: r.result.total ? 'Latest revision of each, newest first.' : 'No report has been generated in this project yet.', components: r.components ?? [] } : failed('list_reports', r);
      }
    } else if (intent === 'view') {
      const s = q.toLowerCase();
      const ord = /\b(first|second|third|fourth|fifth|last|1st|2nd|3rd)\b/.exec(s)?.[1];
      const elSet = [...sets].reverse().find(x => x.kind === 'elements');
      const input = /restore|original|reset (the )?(model|view)/.test(s) ? { command: 'restore' } : /clear/.test(s) ? { command: 'clear' }
        : /isolate/.test(s) ? { command: 'isolate' } : /surrounding|complete floor|whole floor|full floor|complete model|whole model|complete building/.test(s) ? { command: 'surrounding' }
          : /zoom|focus|fly/.test(s) ? { command: 'focus', index: ord ? (ord === 'last' ? (elSet?.items.length ?? 1) : ORD[ord] + 1) : 1 } : { command: 'show' };
      if (input.command === 'show' && /confirmed/.test(s)) { const gapSet = [...sets].reverse().find(x => x.kind === 'elements' && /information gaps/.test(x.label)) ?? [...sets].reverse().find(x => x.kind === 'elements' && /confirmed/.test(x.label)); if (gapSet) input.result_set_id = gapSet.id; }
      const r = await run('model_view', input);
      a = r.ok ? viewAnswer(input, r) : failed('model_view', r);
    } else if (intent === 'refine') {
      const { input, base } = refineInput;
      const r = Object.keys(input).length ? await run('refine_result_set', input) : null;
      a = r?.ok ? refineAnswer(r) : r ? failed('refine_result_set', r) : { ...base0, presentation: 'missing', headline: 'I could not tell how to filter the previous result', summary: 'Say the floor, model, property, status or how many (e.g. "only those on Level 2", "the first three", "which have missing nominal current").', missing: { known: `The latest result: ${base?.label ?? 'none'}.`, missing: 'A filter I can apply deterministically.', checked: 'the question wording', needed: 'A floor, model, property, status or a number.' } };
    } else if (intent === 'inspect') {
      const fromFocus = [...conversation.focus].find(id => /^el:/.test(id));
      const el = context.screen?.element && (context.screen?.changed || !fromFocus) ? { model: context.screen.element.model, globalId: context.screen.element.globalId } : fromFocus ? { model: fromFocus.split(':')[1], globalId: fromFocus.split(':')[2] } : null;
      const asked = /^what is the ([\w ]{2,40}?) of (this|it|that)/i.exec(q)?.[1] ?? /\bits (nominal [a-z]+|rated [a-z]+)\b/i.exec(q)?.[1] ?? null;
      if (el) { const r = await run('describe_model_element', { model: el.model, global_id: el.globalId, ...(asked ? { focus_property: asked } : {}) }); const insp = r.components?.find(c => c.type === 'property_inspector');
        const val = asked && insp ? (insp.relevant[0] ? `${asked[0].toUpperCase()}${asked.slice(1)}: ${insp.relevant[0].value === null || insp.relevant[0].value === '' ? 'no value' : Number(insp.relevant[0].value) === 0 ? 'stated as 0 (not a usable rating)' : insp.relevant[0].value} (${insp.relevant[0].pset}.${insp.relevant[0].name})` : `${asked[0].toUpperCase()}${asked.slice(1)}: not stated for this element`) : null;
        a = r.ok ? { ...base, presentation: 'status', tone: 'info', headline: val ?? insp?.title ?? r.result.element.ifcClass, summary: `${r.result.element.model} model${r.result.element.storey ? `, ${r.result.element.storey}` : ''}. ${r.result.relatedRecords.length ? `Referenced by ${r.result.relatedRecords.map(x => x.id).join(', ')}.` : 'No project record references it.'}`, focus: [`el:${el.model}:${el.globalId}`] } : failed('describe_model_element', r); }
      else a = { ...base, presentation: 'missing', headline: 'Which element?', summary: 'No element is selected or in focus. Select one on the model, or ask me to zoom in on one of the results.', missing: { known: 'No element in focus.', missing: 'The element.', checked: 'the conversation and the screen selection', needed: 'Select an element.' } };
    } else if (intent === 'not_shown') {
      const eqSet = [...sets].reverse().find(x => x.kind === 'records' && x.items.some(i => i.f?.mapped));
      const elSet = [...sets].reverse().find(x => x.kind === 'elements');
      if (eqSet) { const r = await run('refine_result_set', { result_set_id: eqSet.id, field: { name: 'mapped', op: 'equals', value: 'no confirmed match' } });
        a = r.ok ? { ...base, presentation: 'records', tone: 'warn', headline: `${r.result.after} of ${r.result.before} could not be highlighted`, summary: 'They have no CONFIRMED IFC match, so no element is highlighted for them (a proposed or ambiguous match is never shown as the device).', items: r.result.sample.map(i => ({ id: null, title: i.title, detail: [i.expected, `IFC match: ${i.mapped}`].filter(Boolean).join(' · ') })) } : failed('refine_result_set', r); }
      else if (elSet) { const n = elSet.items.filter(i => !i.geo).length; a = { ...base, presentation: 'short', tone: n ? 'warn' : 'ok', headline: n ? `${n} of ${elSet.items.length} could not be highlighted` : `All ${elSet.items.length} could be highlighted`, summary: n ? 'They have IFC metadata but no renderable geometry.' : 'Every element of the last selection has geometry.' }; }
      else a = noEntity('selection');
    } else if (intent === 'waiting_why') {
      const r0 = await run('search_project', { query: clip(q.replace(/[?!.]/g, ''), 200), kinds: ['designInput', 'deliverable', 'review'], limit: 5 });
      const pickDI = r0.ok ? r0.result.candidates.find(c => c.kind === 'designInput') ?? r0.result.candidates[0] : null;
      if (pickDI) {
        const [ev, tr] = [await run('get_record_evidence', { record_id: pickDI.id }), await run('trace_dependencies', { record_id: pickDI.id, direction: 'both', depth: 3 })];
        a = { ...base, presentation: 'status', tone: 'warn', headline: `${pickDI.id}: ${clip(pickDI.title, 90)}`, summary: clip(`${ev.ok ? ev.result.sourceText : ''} ${tr.ok ? `Upstream ${tr.result.upstream?.nodes.length ?? 0}, downstream ${tr.result.downstream?.nodes.length ?? 0} related records; ${[...(tr.result.upstream?.edges ?? []), ...(tr.result.downstream?.edges ?? [])].filter(e => e.unconfirmed).length} relationship(s) unconfirmed.` : ''}`, 600),
          facts: ev.ok ? [['Provenance', `${ev.result.provenance} — ${ev.result.provenanceMeaning}`], ['Register', ev.result.register], ['Evidence status', ev.result.currency?.label]].filter(([, v]) => v).map(([label, value]) => ({ label, value: clip(value, 300) })) : [], focus: [pickDI.id], components: tr.ok ? tr.components ?? [] : [] };
      } else a = noEntity('design input');
    } else if (intent === 'activity_model') {
      const act = (await refsOfKind(refs, k => k === 'activity'))[0] ?? [...conversation.focus].find(id => conversation.entities.find(e => e.id === id)?.kind === 'activity') ?? [...conversation.entities].sort((x, y) => (y.lastTurn ?? 0) - (x.lastTurn ?? 0)).find(e => e.kind === 'activity')?.id ?? null;
      if (act) { const r = await run('investigate_activity', { activity_id: act }); a = r.ok ? { ...base, presentation: 'status', tone: 'info', headline: `Model context of ${act}`, summary: r.result.modelMapping?.status === 'mapped' ? `${act} has a confirmed model mapping: its elements can be shown.` : `${act} has no confirmed link to model elements, so nothing is highlighted for it (no approximate elements are shown). Its storey is ${r.result.activity.storey ?? 'not stated'}.`, components: r.components?.filter(c => c.type === 'model_selection') ?? [], focus: [act] } : failed('investigate_activity', r); }
      else a = noEntity('activity');
    } else if (intent === 'unsupported') {
      a = { ...base, presentation: 'refusal', tone: 'info', headline: 'Not something Ask the Twin can do', summary: 'Ask the Twin is read-only: it cannot approve, confirm, assign, close, change, run a validation, or send anything. It can investigate the record, show who is responsible, or prepare an editable draft for you to send yourself.' };
    } else if (intent === 'draft') {
      let targets = refs.length ? refs : fromState();
      if (targets.length && kindOf(targets[0]) === 'activity') {
        const inv = await run('investigate_activity', { activity_id: targets[0] });
        if (inv.ok) targets = inv.result.prerequisites.filter(p => p.classification === 'blocker').map(p => p.id);
      }
      const type = /coordinat|clash|review request/i.test(q) ? 'coordination' : /recover/i.test(q) ? 'recovery' : /submi/i.test(q) ? 'submission' : /clarif/i.test(q) ? 'clarification' : /remind/i.test(q) ? 'review_reminder' : /escalat/i.test(q) ? 'escalation' : null;
      const activity = conversation.focus.find(id => kindOf(id) === 'activity') ?? null;
      const made = [];
      for (const id of targets.slice(0, 6)) {
        const k = kindOf(id) ?? '';
        const t = type ?? (k === 'issue' ? 'coordination' : k === 'designInput' ? 'information' : k === 'deliverable' ? 'submission' : k === 'review' ? 'review_reminder' : 'information');
        const d = await run('prepare_draft', { record_id: id, draft_type: t, ...(activity && activity !== id ? { activity_id: activity } : {}) });
        if (d.ok) made.push(d.result);
      }
      a = made.length ? { ...base, presentation: 'records', tone: 'info', headline: `${made.length} editable draft${made.length === 1 ? '' : 's'} prepared (not sent)`, summary: 'Open a draft to edit it. Nothing is sent from Project Intelligence.',
        items: made.map(d => ({ id: d.recordId, title: clip(d.subject, 140), detail: clip(`To: ${d.to ?? 'not established (add the recipient)'}${d.cc.length ? ` · CC: ${d.cc.join('; ')}` : ''}${d.simulatedContacts ? ' · simulated contacts' : ''}`, 240) })), focus: made.map(d => d.recordId) }
        : { ...base, presentation: 'missing', headline: 'Nothing to draft yet', summary: 'Say what the draft is about (a record, or ask about one first).', missing: { known: 'No record is in focus in this conversation.', missing: 'The record the draft is about.', checked: 'The conversation state and the screen selection.', needed: 'Ask about a record first, or name it.' } };
    } else if (intent === 'responsible' && !refs.length && [...sets].reverse().find(x => x.kind === 'records' && x.items.length)?.items[0]?.kind === 'equipment') {
      const eqSet = [...sets].reverse().find(x => x.kind === 'records' && x.items.length);
      const rows = eqSet.items.map(i => [i.title, i.f?.provider ?? 'contact not established', i.f?.deliverable ?? '—']);
      await run('refine_result_set', { result_set_id: eqSet.id, first: 50 });
      a = { ...base, presentation: 'table', tone: 'info', headline: [...new Set(rows.map(r => r[1]))].length === 1 ? `${rows[0][1]} provides the schedule information` : 'Who provides the missing schedule information', summary: 'From the responsibility documented for the schedule (its deliverable), not assumed per device.', table: { columns: ['Equipment', 'Provider (documented)', 'Schedule deliverable'], rows } };
    } else if (intent === 'draft_eq') {
      const del = [...sets].reverse().find(x => x.kind === 'records' && x.items.some(i => i.f?.deliverable)).items.find(i => i.f?.deliverable).f.deliverable;
      const d = await run('prepare_draft', { record_id: del, draft_type: 'information' });
      a = d.ok ? { ...base, presentation: 'records', tone: 'info', headline: 'Information request drafted (not sent)', summary: `For the schedule deliverable ${del}: open it to edit. Nothing is sent from Project Intelligence.`, items: [{ id: del, title: d.result.subject, detail: `To: ${d.result.to ?? 'not established (add the recipient)'}` }], focus: [del] } : failed('prepare_draft', d);
    } else if (intent === 'responsible') {
      let targets = refs.length ? refs : fromState();
      if (!targets.length) { const r = await resolve(); if (r?.choices) a = clarify(r.choices); else if (r) targets = [r.id]; }
      if (targets.length && kindOf(targets[0]) === 'activity' && !refs.length) { const inv = await run('investigate_activity', { activity_id: targets[0] }); if (inv.ok) targets = inv.result.prerequisites.filter(p => p.classification === 'blocker').map(p => p.id); }
      const rows = [];
      for (const id of targets.filter(id => !id.startsWith('role:')).slice(0, 8)) {
        const r = await run('get_responsibilities', { record_id: id });
        if (!r.ok) continue;
        const who = [...r.result.responsible, ...r.result.providers][0];
        rows.push([id, who?.role ?? r.result.registerOwner ?? 'not established', who ? who.validation : 'register field only', who?.person ?? 'contact not established', (r.result.escalation ?? []).map(e => e.role).join(', ') || '—']);
      }
      if (rows.length) a = { ...base, presentation: 'table', tone: 'info', headline: rows.every(r => r[1] === rows[0][1]) ? `${rows[0][1]} is responsible` : `Responsibilities for ${rows.length} records`, summary: 'From the project\'s documented responsibilities (contacts only where established and permitted).',
        table: { columns: ['Record', 'Responsible', 'Basis', 'Person', 'Escalation'], rows }, focus: rows.map(r => r[0]) };
      else if (!a.choices?.length) a = noEntity('responsibility');
    } else if (intent === 'waiting_for_others' || intent === 'waiting_on_me' || intent === 'priorities') {
      const view = intent === 'priorities' ? 'priorities' : intent;
      const r = await run('get_role_priorities', { view, limit: 10 });
      if (r.ok) {
        const list = r.result.items ?? r.result.waiting ?? [];
        a = { ...base, presentation: 'records', tone: 'info', headline: view === 'priorities' ? `Your priorities (${r.result.role})` : view === 'waiting_for_others' ? `Waiting for ${list.length} input${list.length === 1 ? '' : 's'}` : `${list.length} item${list.length === 1 ? '' : 's'} others wait for from you`,
          summary: clip(`${r.result.persona.mapping === 'unmapped' ? 'No project role is mapped to this perspective, so this is the project-wide view. ' : ''}${r.result.note ?? ''}`, 300) || `From the ${r.result.role} workspace.`,
          kpis: view === 'priorities' ? r.result.kpis.slice(0, 5).map(k => ({ label: k.label, value: String(k.value), tone: null })) : [],
          items: list.map(x => ({ id: x.id, title: clip(x.title ?? x.required ?? x.expected, 140), tone: /overdue|block/i.test(`${x.status} ${x.why ?? ''}`) ? 'bad' : null,
            detail: clip([x.status, x.due ?? (x.requiredBy ? `required ${x.requiredBy}` : null), x.provider ? `from ${x.provider}` : null, x.receivers ? `to ${x.receivers.join(', ')}` : null, x.why, x.note].filter(Boolean).join(' · '), 300) })),
          focus: list.slice(0, 1).map(x => x.id), result_set: { label: view.replace(/_/g, ' '), ids: list.map(x => x.id) } };
      }
    } else if (intent === 'evidence') {
      const id = refs[0] ?? fromState()[0];
      const r = id ? await run('get_record_evidence', { record_id: id }) : null;
      a = r?.ok ? { ...base, presentation: 'status', tone: 'info', headline: `Evidence for ${id}`, summary: clip(r.result.sourceText, 400),
        facts: [['Register', r.result.register], ['Provenance', `${r.result.provenance} — ${r.result.provenanceMeaning}`], ['ACC document', r.result.document ? `${r.result.document.name} V${r.result.document.version ?? '?'}` : null], ['Evidence status', r.result.currency ? `${r.result.currency.label}${r.result.currency.note ? ` — ${r.result.currency.note}` : ''}` : null], ['Responsibility from', r.result.responsibilitySources.join('; ')]]
          .filter(([, v]) => v).map(([label, value]) => ({ label, value: clip(value, 300) })), focus: [id] } : noEntity('evidence');
    } else if (intent === 'element') {
      const el = context.screen.element;
      const r = await run('describe_model_element', { model: el.model, global_id: el.globalId });
      a = r.ok ? { ...base, presentation: 'status', tone: 'info', headline: `${r.result.element.ifcClass}${r.result.element.name ? ` · ${r.result.element.name}` : ''}`, summary: `${r.result.element.model} model${r.result.element.storey ? `, ${r.result.element.storey}` : ''}. ${r.result.relatedRecords.length ? `Referenced by ${r.result.relatedRecords.map(x => x.id).join(', ')}.` : 'No project record references this element.'}`,
        table: r.result.properties.length ? { columns: ['Property set', 'Property', 'Value'], rows: r.result.properties.slice(0, 20).map(p => [p.pset, p.name, p.value]) } : null, focus: r.result.relatedRecords.map(x => x.id) } : noEntity('model element');
    } else if (intent === 'coordination') {
      const level = /\b(?:level|floor|storey)\s*_?0*(\d{1,2})\b|\b(second|third|fourth|fifth|first)\s+(?:floor|level)\b/i.exec(q);
      const lvlWord = level ? (level[1] ?? { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 }[level[2].toLowerCase()]) : null;
      const filterIds = await refsOfKind(refs, k => k === 'issue');
      const fromSet = !refs.length && (/\b(these|those|them|which of)\b/i.test(q) || /\b(elements?|affected|involved)\b/i.test(q)) ? [...new Set([...conversation.focus, ...set])].filter(id => (kindOf(id) ?? '') === 'issue') : [];
      const focusAct = conversation.focus.find(id => kindOf(id) === 'activity');
      const input = filterIds.length || fromSet.length ? { finding_ids: (filterIds.length ? filterIds : fromSet).slice(0, 20) } : lvlWord ? { level: `Level ${lvlWord}` } : focusAct && /\bit\b|\bthis\b|\bits\b|\bprerequisites?\b/i.test(q) ? { activity_id: focusAct } : {};
      const r = await run('get_coordination_findings', { ...input, ...(/\b(not|un)\s?reviewed\b|\b(need|needs|require|requires)\b.*\breview\b/i.test(q) ? { review_state: 'unreviewed' } : {}), ...(() => { if (input.finding_ids) return {}; const d = [/\b(electrical|cable tray|cable carrier)/i.test(q) && 'electrical', /\b(hvac|mechanical|duct)/i.test(q) && 'hvac', /\b(plumbing|pipe|drain)/i.test(q) && 'plumbing', /\b(structur|beam|column|slab)/i.test(q) && 'struct'].filter(Boolean); return d.length > 1 ? { disciplines: d } : d.length ? { discipline: d[0] } : {}; })(), limit: 12 });
      if (r.ok && /\b(affect|affecting|upcoming|activities)\b/i.test(q) && !input.finding_ids) r.result.findings = r.result.findings.filter(x => x.activities.length);
      if (r.ok) a = coordinationAnswer(r);
    } else if (intent === 'more') {
      const lp = conversation.lastPaged;
      if (lp && lp.page < lp.pages) { const r = await run(lp.tool, { ...lp.input, page: lp.page + 1 }); a = r.ok ? render(lp.tool, r.result, { ...lp.input, page: lp.page + 1 }) : failed(lp.tool, r); }
      else a = { ...base, presentation: 'missing', tone: 'info', headline: lp ? 'That was the last page' : 'There is no list to continue', summary: lp ? `All ${lp.total} results were shown.` : 'Ask a question that returns a list first.' };
    } else if (intent === 'topology') {
      a = { ...base, presentation: 'missing', tone: 'info', headline: 'Element connectivity is not available',
        summary: 'The converted models keep each element\'s properties and storey, not the connections between elements (ports and flow topology), so which elements are connected cannot be answered or shown.',
        missing: { known: 'Element classes, storeys and properties, including any system name property.', missing: 'The connections between elements.', checked: 'The converted model data available to Ask the Twin.', needed: 'An IFC connectivity extraction (not part of this phase); meanwhile ask for the elements of a system by its system name property.' } };
    } else if (intent === 'engineering') {
      a = { ...base, presentation: 'missing', tone: 'info', headline: 'This needs an engineering decision, not a project lookup',
        summary: 'Ask the Twin reports what the project data states (requirements, schedules, model properties, findings); it does not size, select or calculate engineering solutions.',
        missing: { known: 'The project data can show what is stated for these items (schedule values, model properties, requirements).', missing: 'An engineering design decision or calculation.', checked: 'Nothing: this is not answerable from project records.', needed: 'The responsible designer; ask "Who is responsible for …" or "What do the schedules say about …".' } };
    } else if (intent === 'model_findings') {
      const model = /\bele(ctrical)?\b/i.test(q) ? 'ELE' : /\bhvac\b/i.test(q) ? 'HVAC' : /\bmep\b/i.test(q) ? 'MEP' : null;
      const input = { status: /\bsuperseded\b/i.test(q) ? 'superseded' : /\bcleared|resolved\b/i.test(q) ? 'cleared' : 'unresolved', ...(model ? { model } : {}) };
      const r = await run('get_model_findings', input);
      a = r.ok ? render('get_model_findings', r.result, input) : failed('get_model_findings', r);
      if (r.ok && !r.result.total) { const v = await run('get_validation_results', {}); if (v.ok && v.result.summary.rules) a = render('get_validation_results', v.result, {}); }
    } else if (intent === 'quality') {
      const r = await run('get_data_quality', {}); a = r.ok ? render('get_data_quality', r.result, {}) : failed('get_data_quality', r);
    } else if (intent === 'governance') {
      const topic = /\b(procedures?|escalat\w*)\b/i.test(q) ? 'procedures' : /\b(approved|decision)/i.test(q) ? 'decisions' : /\b(perspectives?|personas?|mapp(ing|ed))\b/i.test(q) ? 'persona_mappings' : 'roles';
      const r = await run('get_governance', { topic }); a = r.ok ? render('get_governance', r.result, { topic }) : failed('get_governance', r);
    } else if (intent === 'versions') {
      const scope = /\b(stale|out of date|outdated)\b/i.test(q) ? 'stale_results' : /\bmodels?\b/i.test(q) ? 'models' : /\b(documents?|schedules?|requirements?|files?)\b/i.test(q) ? 'documents' : 'all';
      const focusDel = /\b(its|this|it)\b/i.test(q) ? [...conversation.focus].find(id => conversation.entities.find(e => e.id === id)?.kind === 'deliverable') : null;
      let accName = null;
      if (focusDel) { const d = await run('get_information_delivery', { deliverable_id: focusDel }); accName = d.ok ? d.result.deliverables[0]?.accFile?.name ?? null : null; }
      const name0 = keywords(q).replace(/\b(changed|change|changes|latest|version|versions|stale|newer|model|models|since|that|validation|has|have|been|out|date|outdated|read|yet|not|results?)\b/g, ' ').replace(/\s+/g, ' ').trim();
      const name = accName ?? name0;
      let r = await run('get_versions', { scope, ...(name.length > 3 && scope !== 'stale_results' ? { name: name.slice(0, 120) } : {}) });
      if (r.ok && name.length > 3 && !(r.result.documents ?? []).length && !(r.result.models ?? []).length) r = await run('get_versions', { scope });
      a = r.ok ? render('get_versions', r.result, { scope }) : failed('get_versions', r);
    } else if (intent === 'validation') {
      let rule = (await refsOfKind(ids, k => k === 'rule'))[0] ?? null;
      const wantsElements = /\b(elements?|why|reason|fail(ed|ing)? because|actual|expected|values?)\b/i.test(q) && !/\bhow many\b/i.test(q);
      if (!rule && (wantsElements || /\b(this|that|it)\b/i.test(q))) rule = [...conversation.focus, ...(conversation.resultSets[0]?.ids ?? [])].find(id => conversation.entities.find(e => e.id === id)?.kind === 'rule') ?? null;
      const view = /\brun history|runs? (of|for)|when was .* run\b/i.test(q) ? 'run_history' : rule && (wantsElements || /\b(fail|failed|failing)\b/i.test(q)) ? 'failed_elements' : 'summary';
      const vdisc = /\b(structural|architectural|electrical|mechanical|mep|plumbing|fire)\b/i.exec(q)?.[1];
      const input = { view, ...(rule ? { rule_id: rule } : {}), ...(/\binsufficient\b/i.test(q) ? { result: 'insufficient' } : {}), ...(view === 'summary' && vdisc ? { discipline: vdisc.replace(/al$/, '') } : {}), ...(view === 'summary' && /\bfail(ing|ed|s)?\b/i.test(q) && !rule ? { failing_only: true } : {}) };
      const r = await run('get_validation_results', input); a = r.ok ? render('get_validation_results', r.result, input) : failed('get_validation_results', r);
    } else if (intent === 'requirements') {
      const cov = /\b(no rule|without (a |an )?(approved )?rule|not (yet )?(validated|checked))\b/i.test(q) ? 'no_rule' : /\bdraft\b/i.test(q) ? 'draft_rule' : /\b(manual|cannot be checked|can't be checked|not automat)/i.test(q) ? 'manual_or_unsupported' : null;
      const words = keywords(q).replace(/\b(requirements?|clauses?|rules?|shall|mandatory|which|have|has|not|yet|validated|checked|draft|manual|automatically|list|all)\b/g, ' ').replace(/\s+/g, ' ').trim();
      const input = { ...(cov ? { coverage: cov } : {}), ...(/\bmandatory\b/i.test(q) ? { statement_type: 'mandatory' } : {}), ...(words.length > 2 ? { text: words.slice(0, 120) } : {}) };
      let r = await run('get_requirements', input);
      if (r.ok && !r.result.requirements.length && input.text) { const { text, ...rest } = input; r = await run('get_requirements', rest); }
      a = r.ok ? render('get_requirements', r.result, input) : failed('get_requirements', r);
    } else if (intent === 'equipment') {
      const ident = (await refsOfKind(ids, k => k === 'equipment'))[0] ?? (ids.length ? null : /\b([A-Z]{1,4}[\s-]?\d{1,3})\b/.exec(q.replace(/\b(Level|Floor|L)\s*\d+/gi, ''))?.[1] ?? null);
      const prop = PROPERTY_WORDS.find(([re]) => re.test(q.toLowerCase()))?.[1] ?? null;
      const cat = /air handling|\bahus?\b/i.test(q) ? 'air handling' : /fan coil|\bfcus?\b/i.test(q) ? 'fan coil' : /\bpumps?\b/i.test(q) ? 'pump' : /\bfans?\b/i.test(q) ? 'fan' : null;
      const eqRecent = [...sets].reverse().find(x => x.kind === 'records' && x.items[0]?.kind === 'equipment');
      const input = /\bcompare|comparison|\bschedule (and|vs\.?|versus) (the )?model\b/i.test(q) && (ident || eqRecent) ? { view: 'profile', identifier: ident ?? eqRecent.items.find(i => i.f?.mapped === 'confirmed')?.title ?? eqRecent.items[0].title }
        : /\bcompleteness\b/i.test(q) ? { view: 'register' }
        : /\b(total|sum|combined|add up|altogether|overall)\b/i.test(q) && prop ? { view: 'sum', property: prop, ...(cat ? { category: cat } : {}) }
        : /\b(missing|gaps?|blank|incomplete|not stated|no value)\b/i.test(q) ? { view: 'gaps' }
          : ident ? { view: 'profile', identifier: ident } : { view: 'register', ...(cat ? { category: cat } : {}) };
      let r = await run('get_equipment', input);
      if (!r.ok && input.view === 'profile') { r = await run('get_equipment', { view: 'register' }); }
      a = r.ok ? render('get_equipment', r.result, { ...input, properties: /\bpropert(y|ies)\b|\bcompleteness\b/i.test(q) && input.view === 'register' }) : failed('get_equipment', r);
    } else if (intent === 'delivery') {
      let del = (await refsOfKind(ids, k => k === 'deliverable'))[0] ?? null;
      if (!del && /^(has|have|is|was) (the )?.+\b(been )?(accepted|submitted|reviewed|approved|authori[sz]ed)\b/i.test(q)) { const r0 = await resolve(['deliverable']); if (r0 && !r0.choices) del = r0.id; }
      const status = /attention|urgent/i.test(q) ? 'attention' : /reviews?\b.*\b(outstanding|pending|open|awaiting)|(outstanding|pending) reviews?/i.test(q) ? 'awaiting_review' : /acknowledg/i.test(q) ? 'acknowledgement_outstanding' : /superseded/i.test(q) ? 'superseded_revisions' : /\blate|overdue\b/i.test(q) ? 'late' : /\bat risk\b/i.test(q) ? 'at_risk' : /\bnot (been )?submitted|missing\b/i.test(q) ? 'not_submitted' : /\b(awaiting|under) review|submitted but\b/i.test(q) ? 'awaiting_review' : /\breturned|rejected\b/i.test(q) ? 'returned' : /\baccepted|authori[sz]ed\b/i.test(q) && !/\bnot accepted\b/i.test(q) ? 'accepted' : 'all';
      const input = del ? { deliverable_id: del } : { status, ...(/\b(affect|affects|affecting|needed by|upcoming|construction|work)\b/i.test(q) && status === 'all' ? { affects_activities: true } : {}), ...(/\belectrical\b/i.test(q) ? { discipline: 'Electrical' } : /\bmechanical|hvac\b/i.test(q) ? { discipline: 'Mechanical' } : /\bstructur/i.test(q) ? { discipline: 'Structural' } : /\barchitect/i.test(q) ? { discipline: 'Architecture' } : {}) };
      const r = await run('get_information_delivery', input); a = r.ok ? render('get_information_delivery', r.result, input) : failed('get_information_delivery', r);
    } else if (intent === 'dependencies') {
      let target = refs[0] ?? fromState()[0] ?? null;
      if (!target) { const r0 = await resolve(); if (r0?.choices) a = clarify(r0.choices); else if (r0) target = r0.id; }
      if (target && !String(target).includes(':')) {
        const direction = /\b(downstream|affect|affected|knock-?on|successor|need[s]? it|depends on it|impact)\b/i.test(q) ? 'downstream' : /\b(upstream|predecessor|need|needs|depend(s)? on|waiting)\b/i.test(q) ? 'upstream' : 'both';
        const input = { record_id: target, direction, depth: /affected|impact|knock-?on/i.test(q) ? 6 : 3 };
        const r = await run('trace_dependencies', input); a = r.ok ? render('trace_dependencies', r.result, input) : failed('trace_dependencies', r);
        if (r.ok) {
          const edges = [...(r.result.upstream?.edges ?? []), ...(r.result.downstream?.edges ?? [])];
          if (/\brelationships? (are|is) (confirmed|unconfirmed|validated)/i.test(q)) {
            const by = edges.reduce((m, e) => { m[e.validation] = (m[e.validation] ?? 0) + 1; return m; }, {});
            a.headline = `${edges.filter(e => !e.unconfirmed).length} of ${edges.length} relationships are documented, register or confirmed; ${edges.filter(e => e.unconfirmed).length} unconfirmed`;
            a.summary = `By validation state: ${Object.entries(by).map(([k, v]) => `${v} ${k.replace(/_/g, ' ')}`).join(', ')}. Unconfirmed (suggested or inferred) relationships are drawn dashed and do not change readiness.`;
          } else if (/\bevidence\b/i.test(q)) {
            const un = edges.filter(e => (/unconfirmed/i.test(q) ? e.unconfirmed : !e.unconfirmed));
            a = { ...base, presentation: 'records', tone: 'info', headline: un.length ? `${un.length} ${/unconfirmed/i.test(q) ? 'unconfirmed' : 'confirmed'} relationship${un.length === 1 ? '' : 's'} around ${target}` : `No ${/unconfirmed/i.test(q) ? 'unconfirmed' : 'confirmed'} relationship around ${target}`,
              summary: 'Each with its validation state and the documentary evidence it was extracted from (where it comes from a document).', items: un.slice(0, 10).map(e => ({ id: null, title: `${e.from} → ${e.to} · ${e.relation ?? 'relationship'} (${e.validation})`, detail: e.evidence ? `${e.evidence.file} · ${e.evidence.location}: “${e.evidence.excerpt}”` : `source: ${e.source} (no document excerpt stored)` })), focus: [target], components: r.components ?? [] };
          } else if (/affected/i.test(q)) {
            const acts = (r.result.downstream?.nodes ?? []).filter(n => n.kind === 'activity');
            a.headline = `${acts.length} activit${acts.length === 1 ? 'y' : 'ies'} could potentially be affected by ${target}`;
            a.summary = `${acts.map(n => `${n.id} ${n.title}${n.status ? ` (${String(n.status).replace(/_/g, ' ').toLowerCase()})` : ''}`).join('; ') || 'none downstream'}. Potential impact only: no delay is calculated.`;
          }
        }
      } else if (!a.choices?.length) a = noEntity('record');
    } else if (intent === 'model') {
      const lc = q.toLowerCase();
      const cls = CLASS_WORDS.find(([re]) => re.test(lc))?.[1] ?? /\b(Ifc[A-Za-z]+)\b/.exec(q)?.[1] ?? null;
      const model = /\bele(ctrical)?\b/i.test(q) ? 'electrical' : /\bhvac\b/i.test(q) ? 'hvac' : /\bmep\b/i.test(q) ? 'mep' : /\bstruct(ural)?\b|\bstruc\b/i.test(q) ? 'struct' : /\barchitect(ural|ure)?\b/i.test(q) ? 'architect' : null;
      const pm = /\b(?:without|missing|no)\s+(?:an?\s+|the\s+)?([A-Za-z_]+(?:\.[A-Za-z_]+)?)\b/.exec(q);
      const namedStorey = levelOf(q) ?? /\bon the (mezzanine|basement|roof|ground floor|attic|parking( level)?|foundation|podium|plant room level|terrace)\b/i.exec(q)?.[1] ?? null;
      const input = { ...(cls ? { ifc_class: cls } : {}), ...(namedStorey ? { storey: namedStorey } : {}), ...(model ? { model } : {}), group_by: /\bper storey|by storey|each storey|per floor|by floor\b/i.test(q) ? 'storey' : /\bper model|by model|each model\b/i.test(q) ? 'model' : 'class',
        ...(pm && /\b(property|value|pset|classification|code|rating|tag)\b/i.test(q) ? { property: { ...(pm[1].includes('.') ? { pset: pm[1].split('.')[0], name: pm[1].split('.')[1] } : { name: pm[1] }), condition: 'missing' } } : {}) };
      let r = await run('query_model', input);
      let note = '';
      if (!r.ok && input.model) { const { model: _m, ...rest } = input; note = `No converted ${input.model} model: counted in all models. `; r = await run('query_model', rest); }
      a = r.ok ? render('query_model', r.result, input) : failed('query_model', r);
      if (note) a.summary = note + a.summary;
    } else if (intent === 'document') {
      const name = q.replace(/^(tell me about|describe|open|show me|summari[sz]e)\s+(the\s+)?/i, '').replace(/[?!.]/g, '').trim();
      const r = await run('get_document', { document: name.slice(0, 160) });
      if (!r.ok) { const r2 = await run('search_documents', { view: 'search', query: keywords(name).slice(0, 200) || name.slice(0, 200) }); a = r2.ok ? render('search_documents', r2.result, {}) : failed('search_documents', r2); }
      else a = render('get_document', r.result, {});
    } else if (intent === 'documents') {
      const listing = /\b(which|what|list)\b.*\bdocuments?\b(?!.*\b(say|mention|about|contain)\b)|\bdocument register\b|\bhow many documents\b/i.test(q);
      const kw = keywords(q);
      const input = listing || !kw ? { view: 'inventory' } : { view: 'search', query: kw.slice(0, 200) };
      const r = await run('search_documents', input); a = r.ok ? render('search_documents', r.result, { ...input, byDocument: /^(which|what) (documents?|files?|drawings?|specifications?)\b/i.test(q) }) : failed('search_documents', r);
    } else if (intent === 'describe' && refs.length === 1 && await kindOfRef(refs[0]) && !['activity'].includes(await kindOfRef(refs[0]))) {
      const id = refs[0], k = await kindOfRef(id);
      const call = k === 'issue' ? ['get_coordination_findings', { finding_ids: [id] }] : ['deliverable', 'review'].includes(k) ? ['get_information_delivery', { deliverable_id: id }]
        : k === 'rule' ? ['get_validation_results', { rule_id: id }] : k === 'requirement' ? ['get_requirements', { requirement_id: id }] : k === 'equipment' ? ['get_equipment', { view: 'profile', identifier: id.replace(/^eq:/, '') }] : ['get_record_evidence', { record_id: id }];
      const r = await run(call[0], call[1]);
      if (!r.ok && call[0] === 'get_information_delivery') { const r2 = await run('get_record_evidence', { record_id: id }); a = r2.ok ? evidenceAnswer(id, r2) : failed('get_record_evidence', r2); }
      else if (call[0] === 'get_coordination_findings' && r.ok) a = coordinationAnswer(r);
      else if (call[0] === 'get_record_evidence') a = r.ok ? evidenceAnswer(id, r) : failed(call[0], r);
      else a = r.ok ? render(call[0], r.result, call[1]) : failed(call[0], r);
    } else if (intent === 'readiness' || intent === 'describe') {
      let target = (await refsOfKind(refs, k => k === 'activity'))[0] ?? null;
      if (!target && !refs.length && /\b(it|this|that)\b/i.test(q)) target = fromState().find(id => kindOf(id) === 'activity') ?? null;
      if (!target && !/\b(construction|activities|what is blocking|what's blocking|anything|overall|project)\b/i.test(q)) { const r = await resolve(['activity']); if (r?.choices) a = clarify(r.choices); else if (r) target = r.id; }
      if (target) a = (await describeActivity(target, /coordinat|clash/i.test(q))) ?? noEntity('activity');
      else if (refs.length && !a.choices?.length) {
        // a non-activity record: what it holds up = the records that depend on it (bounded traversal)
        const input = { record_id: refs[0], direction: 'downstream', depth: 2 };
        const r = await run('trace_dependencies', input);
        a = r.ok ? render('trace_dependencies', r.result, input) : failed('trace_dependencies', r);
      }
      if (!a.headline && !a.choices?.length) {
        const status = /\bcan (start|begin|proceed|go ahead)|\bready to (start|begin|go)|\bwhich .* (are|is) ready\b/i.test(q) ? 'PASSES' : /\bat risk\b/i.test(q) ? 'AT_RISK' : /\b(intervention|attention|need)\b/i.test(q) ? 'NEEDS_INTERVENTION' : 'BLOCKED';
        const late = /\b(forecast|late (delivery|deliveries|materials?)|arrive late|delivered late)\b/i.test(q);
        const history = /\b(history|trend|over time|last (month|week)|previous (week|assessment)|compared (to|with) (last|before))\b/i.test(q);
        const overview = /\b(current|overall|summary|breakdown|distribution|by (discipline|floor|storey|week)|construction readiness|readiness (status|summary))\b/i.test(q) && !/\b(blocked|at risk|intervention|can (start|begin))\b/i.test(q);
        const groupBy = /\bby discipline\b/i.test(q) ? 'discipline' : /\bby (floor|storey|level)\b/i.test(q) ? 'storey' : /\bby week\b/i.test(q) ? 'week' : null;
        const disc = /\b(electrical|mechanical|hvac|plumbing|architecture|architectural|structural|fire protection|interiors)\b/i.exec(q)?.[1];
        const r = await run('get_readiness', { status: late || overview ? 'ALL' : status, limit: overview || groupBy ? 30 : 15, ...(levelOf(q) ? { storey: levelOf(q) } : {}), ...(late ? { forecast_late: true } : {}), ...(groupBy ? { group_by: groupBy } : {}), ...(disc ? { discipline: disc.replace(/architectural/i, 'Architecture') } : {}) }, ctxFor(period));
        if (r.ok) {
          const s = r.result.summary, list = r.result.activities;
          a = { ...base, presentation: 'records', tone: s.BLOCKED ? 'bad' : s.AT_RISK ? 'warn' : 'ok',
            headline: overview ? `${s.activities} activities assessed: ${s.BLOCKED ?? 0} blocked, ${s.AT_RISK ?? 0} at risk, ${s.INSUFFICIENT_EVIDENCE ?? 0} insufficient evidence, ${s.PASSES ?? 0} pass${groupBy ? ` · by ${groupBy}` : ''}` : `${list.length} activit${list.length === 1 ? 'y' : 'ies'}${disc ? ` (${disc})` : ''} ${late ? 'with a prerequisite forecast after its need date' : status === 'PASSES' ? 'pass every configured check (can start, subject to site checks)' : status === 'BLOCKED' ? 'blocked' : status === 'AT_RISK' ? 'at risk' : 'need intervention'}${r.result.filter.storey ? ` on ${r.result.filter.storey}` : ''} (${r.result.assessment.horizon})`,
            summary: `${history ? `Readiness history is ${r.result.history}; this is the current assessment only. ` : ''}Readiness assessment as of ${r.result.assessment.date}: ${s.activities} activities in the window; ${s.PASSES ?? 0} ready, ${s.AT_RISK ?? 0} at risk, ${s.BLOCKED ?? 0} blocked, ${s.INSUFFICIENT_EVIDENCE ?? 0} with insufficient evidence.`,
            kpis: [['Activities', s.activities], ['Ready', s.PASSES ?? 0, 'ok'], ['At risk', s.AT_RISK ?? 0, 'warn'], ['Blocked', s.BLOCKED ?? 0, 'bad']].map(([label, value, tone]) => ({ label, value: String(value), tone: tone ?? null })),
            items: list.map(x => ({ id: x.id, title: clip(x.name, 140), tone: x.status === 'BLOCKED' ? 'bad' : x.status === 'AT_RISK' ? 'warn' : 'info',
              detail: clip([`starts ${x.plannedStart}`, `${x.blockers} blocking, ${x.risks ?? 0} at risk`, x.owner, ...(x.forecastLate ?? []).map(p => `${p.id} forecast ${p.forecast} (needed ${p.requiredBy})`), x.recommendedAction ? `next: ${x.recommendedAction}` : null].filter(Boolean).join(' · '), 300) })),
            next_action: list[0]?.recommendedAction ? clip(`${list[0].id}: ${list[0].recommendedAction}`, 300) : null, focus: list.map(x => x.id).slice(0, 8), result_set: { label: `${status.toLowerCase().replace(/_/g, ' ')} activities`, ids: list.map(x => x.id) } };
        }
      }
    }
    if (!a.headline) a = { ...base, presentation: 'missing', tone: 'info', headline: 'I could not map this question without the AI model',
      summary: 'Direct lookup understands questions about readiness and blockers, a named or selected activity, coordination findings, requirements and validation results, equipment, documents, deliverables, dependencies, model element counts, versions, governance, data quality, responsibilities, what you are waiting for, your priorities, evidence and drafts.',
      missing: { known: 'The AI model is unavailable, so only direct lookups are possible.', missing: 'A lookup that matches this question.', checked: 'The question wording and the conversation state.', needed: 'Rephrase (e.g. "What is blocking construction next week?", "Which requirements have no rule yet?", "Who is responsible for it?") or restore the AI model.' },
      follow_ups: ['What is blocking construction next week?', 'What should I focus on today?', 'Which coordination findings need review?'] };
    async function refsOfKind(list, ok) { const out = []; for (const id of list) if (ok(await kindOfRef(id))) out.push(id); return out; }
    async function kindOfRef(id) {
      if (kindCache.has(id)) return kindCache.get(id);
      let k = kindOf(id);
      if (!k) { const sr = await run('search_project', { query: id, limit: 3 }); k = sr.ok ? sr.result.candidates.find(c => c.id === id)?.kind ?? null : null; }
      if (!k) { const rr = await tools.run('get_validation_results', { rule_id: id }, toolCtx); if (rr.ok) k = 'rule'; }
      if (!k) { const eqr = await tools.run('get_equipment', { view: 'profile', identifier: id }, toolCtx); if (eqr.ok) k = 'equipment'; }
      kindCache.set(id, k); return k;
    }
    function coordinationAnswer(r) {
      const f = r.result.findings, unrev = f.filter(x => x.reviewKey === 'unreviewed').length;
      return { ...base, presentation: 'records', tone: unrev ? 'warn' : 'info', headline: `${f.length} coordination finding${f.length === 1 ? '' : 's'}${unrev ? `, ${unrev} not reviewed` : ''}`,
        summary: `${unrev ? `${unrev} ${unrev === 1 ? 'is a computed intersection that no engineer has reviewed' : 'are computed intersections that no engineer has reviewed'}: not confirmed clashes. ` : ''}${r.result.definitions}`,
        items: f.map(x => ({ id: x.id, title: clip(x.title, 140), tone: x.activities.some(y => y.classification === 'blocker') ? 'bad' : 'warn',
          detail: clip([`geometry: ${x.geometry}`, `review: ${x.review}`, x.location, x.elementClasses, x.activities.length ? `affects ${x.activities.map(y => `${y.id} (${y.gate}${y.classification === 'blocker' ? ', blocking' : ''})`).join(', ')}` : null, x.responsible ? `responsible: ${x.responsible}` : null, x.stale?.length ? `stale: ${x.stale.join('; ')}` : null].filter(Boolean).join(' · '), 320) })),
        focus: f.slice(0, 1).map(x => x.id), result_set: { label: 'coordination findings', ids: f.map(x => x.id) } };
    }
    function evidenceAnswer(id, r) {
      return { ...base, presentation: 'status', tone: 'info', headline: `${id} · ${clip(r.result.record.title, 100)}`, summary: clip(r.result.sourceText, 400),
        facts: [['Kind', r.result.record.kind], ['Register', r.result.register], ['Provenance', `${r.result.provenance} — ${r.result.provenanceMeaning}`], ['ACC document', r.result.document ? `${r.result.document.name} V${r.result.document.version ?? '?'}` : null], ['Evidence status', r.result.currency ? r.result.currency.label : null]]
          .filter(([, v]) => v).map(([label, value]) => ({ label, value: clip(value, 300) })), focus: [id] };
    }
    function viewAnswer(input, r) {
      const x = r.result;
      if (input.command === 'restore') return { ...base, presentation: 'short', tone: 'info', headline: 'Restoring the model', summary: x.note, noComponents: true };
      if (input.command === 'clear') return { ...base, presentation: 'short', tone: 'info', headline: 'Clearing the highlighting', summary: x.note, noComponents: true };
      if (input.command === 'focus' && !x.element.geometry) return { ...base, presentation: 'missing', tone: 'warn', headline: `${x.element.name ?? x.element.ifcClass} has no geometry: it cannot be shown`, summary: `It is in the ${x.element.model} model metadata (${x.element.ifcClass}) without a renderable shape, so the viewer cannot frame or highlight it. Its properties can be inspected.`, focus: [`el:${x.element.model}:${x.element.globalId}`] };
      if (input.command === 'focus') return { ...base, presentation: 'status', tone: 'info', headline: `Zooming in on ${x.element.name && x.element.name !== '-' ? x.element.name : x.element.ifcClass} (${x.index} of ${sets.find(z => z.id === x.resultSet)?.items.length ?? '?'})`,
        summary: x.element.geometry ? `${x.element.ifcClass} in ${x.element.model}${x.element.storey ? `, ${x.element.storey}` : ''}. The viewer flies to it; the rest of the selection stays highlighted.` : `${x.element.ifcClass} has no renderable geometry in ${x.element.model}: it cannot be framed, only inspected.`, focus: [`el:${x.element.model}:${x.element.globalId}`] };
      return { ...base, presentation: 'short', tone: 'info', headline: input.command === 'isolate' ? `Isolating ${x.withGeometry} element${x.withGeometry === 1 ? '' : 's'}` : input.command === 'surrounding' ? 'Showing the surrounding model' : `Showing ${x.withGeometry} element${x.withGeometry === 1 ? '' : 's'}`,
        summary: `${x.label} (${x.resultSet}).${x.withoutGeometry ? ` ${x.withoutGeometry} have IFC metadata but no geometry and cannot be shown.` : ''}${input.command === 'isolate' ? ' Everything else is hidden until you show the surrounding model or restore it.' : ''}`, noComponents: true };
    }
    function refineAnswer(r) {
      const x = r.result;
      const prop = x.property;
      return { ...base, presentation: 'status', tone: x.notResolved ? 'warn' : 'info', headline: `${x.after} of ${x.before}${prop ? ` with ${prop.property[0].split('.').pop()} missing` : ''}${x.applied.length ? ` · ${x.applied.map(t => t.split(':')[0].split(' (')[0]).join(', ')}` : ''}`,
        summary: clip([x.applied.join('; '), prop?.note, x.note].filter(Boolean).join(' '), 600), focus: x.kind === 'records' ? x.sample.slice(0, 1).map(i => i.id) : [],
        result_set: x.kind === 'records' ? { label: 'filtered', ids: x.sample.map(i => i.id) } : null };
    }
    function failed(tool, r) { return { ...base, presentation: 'missing', tone: 'info', headline: r.error?.code === 'NOT_FOUND' ? 'Not found in this project' : 'The lookup could not answer this', summary: clip(r.error?.message ?? '', 300), missing: { known: '', missing: clip(r.error?.message ?? '', 300), checked: tool, needed: 'Rephrase with the record, document or equipment name.' } }; }
    function pageNote(pg) { return pg && pg.more ? ` Showing ${pg.page === 1 ? 'the first' : `page ${pg.page} of ${pg.pages},`} ${pg.pageSize} of ${pg.total}; ask "show more" for the rest.` : ''; }
    function render(tool, x, input) {
      const yes = v => (v ? 'yes' : 'no');
      if (tool === 'get_requirements') {
        if (!x.summary.current) return { ...base, presentation: 'missing', headline: 'No requirements in this project', summary: x.note ?? '', missing: { known: 'No requirement document has been processed.', missing: 'Requirement statements.', checked: 'Requirement Intelligence', needed: 'Process the requirement documents in Requirements.' } };
        const cov = x.summary.byRuleCoverage;
        return { ...base, presentation: 'records', tone: 'info', headline: `${x.paging.total} requirement${x.paging.total === 1 ? '' : 's'}${input.coverage === 'no_rule' ? ' without a rule (not validated)' : input.coverage === 'draft_rule' ? ' with only a draft rule' : input.coverage === 'manual_or_unsupported' ? ' needing manual review or other capability' : ''}`,
          summary: `${x.summary.current} current requirements from ${x.documents.length} document${x.documents.length === 1 ? '' : 's'}; ${cov.approved_rule ?? 0} with an approved rule, ${cov.draft_rule ?? 0} with a draft rule only, ${cov.no_rule ?? 0} with no rule. None is reviewed unless stated.${pageNote(x.paging)}`,
          items: x.requirements.map(r => ({ id: r.id, title: clip(`${r.clause ? `${r.clause}: ` : ''}${r.text}`, 180), tone: r.ruleCoverage === 'no_rule' ? 'warn' : null, detail: clip([r.statementType, `${r.document} · ${r.location}`, `capability: ${String(r.capability ?? 'not stated').replace(/_/g, ' ')}`, r.rules.length ? `rules: ${r.rules.map(z => `${z.id} v${z.version} ${z.status}`).join(', ')}` : 'no rule', `review: ${r.reviewStatus}`].join(' · '), 320) })),
          focus: x.requirements.slice(0, 1).map(r => r.id), result_set: { label: 'requirements', ids: x.requirements.map(r => r.id) } };
      }
      if (tool === 'get_validation_results') {
        if (x.runs) return { ...base, presentation: 'table', tone: 'info', headline: `Run history (${x.paging.total} run${x.paging.total === 1 ? '' : 's'})`, summary: `${x.note}${pageNote(x.paging)}`, table: { columns: ['Run', 'Rule', 'Version', 'Authoritative', 'Status', 'Failed / applicable', 'When'], rows: x.runs.map(r => [r.runId, r.rule, `v${r.ruleVersion}`, yes(r.authoritative), r.status, `${r.totals?.failed ?? 0} / ${r.totals?.applicable ?? 0}`, String(r.at ?? '').slice(0, 16)]) } };
        if (x.elements) return x.elements.length ? { ...base, presentation: 'table', tone: 'warn', headline: `${x.paging.total} element${x.paging.total === 1 ? '' : 's'} ${x.result === 'fail' ? 'fail' : `are ${x.result}`} ${x.rule.id}`, summary: `${x.rule.title} (rule v${x.rule.version}, ${x.rule.status}; run ${x.run.runId}${x.run.authoritative ? '' : ', not authoritative'}${x.run.stale?.length ? `; stale: ${x.run.stale.join('; ')}` : ''}).${x.requirement ? ` Requirement: ${x.requirement.text} (${x.requirement.source}).` : ''}${pageNote(x.paging)}`,
          table: { columns: ['Model', 'Element', 'Class', 'Expected', 'Actual / reason'], rows: x.elements.map(e => [e.model, e.name ?? e.globalId, e.ifcClass ?? '', e.expected, e.actual ?? e.reason]) }, focus: [x.rule.id] }
          : { ...base, presentation: 'short', tone: 'ok', headline: `No ${x.result ?? 'failing'} elements`, summary: x.note ?? `The latest run of ${x.rule?.id ?? 'this rule'} has no ${x.result} elements.` };
        if (!x.summary.rules) return { ...base, presentation: 'missing', headline: 'No validation rules in this project', summary: x.note ?? '', missing: { known: 'No requirement has been turned into a rule.', missing: 'Rules and results.', checked: 'Requirement Intelligence', needed: 'Write and approve rules in Requirements.' } };
        if (input.rule_id && x.rules.length === 1) {
          const r1 = x.rules[0], run = r1.latestAuthoritativeRun;
          return { ...base, presentation: 'status', tone: r1.stale.length ? 'warn' : 'info', headline: `${r1.id} v${r1.versions.at(-1).version} · ${r1.state}`,
            summary: run ? `${r1.title}. Rule version ${run.version} (${r1.versions.find(v => v.version === run.version)?.status ?? 'approved'}${r1.versions.find(v => v.version === run.version)?.decidedBy ? ` by ${r1.versions.find(v => v.version === run.version).decidedBy}` : ''}) was run on ${run.perModel.map(p => `${p.model} V${p.version}`).join(', ')} (${String(run.at).slice(0, 10)}, run ${run.runId}). ${r1.stale.length ? `STALE: ${r1.stale.join('; ')}.` : 'Those are the latest converted model versions: the result is current.'}` : `${r1.title}: ${r1.state}.`,
            facts: [['Versions', r1.versions.map(v => `v${v.version} ${v.status}`).join(', ')], ['Result', run ? `${run.totals.failed} failed, ${run.totals.passed} passed, ${run.totals.insufficient} insufficient of ${run.totals.applicable}` : 'none']].map(([label, value]) => ({ label, value })), focus: [r1.id] };
        }
        return { ...base, presentation: 'table', tone: x.summary.totalsAcrossApprovedRules.failed ? 'warn' : 'ok', headline: `${x.summary.approved} approved rule${x.summary.approved === 1 ? '' : 's'}: ${x.summary.totalsAcrossApprovedRules.failed} failing element${x.summary.totalsAcrossApprovedRules.failed === 1 ? '' : 's'}${x.summary.stale ? `, ${x.summary.stale} stale result${x.summary.stale === 1 ? '' : 's'}` : ''}`,
          summary: `${x.summary.rules} rules in total; only approved rules' authoritative runs are results (${x.summary.withResults} with results). Draft rules have no result.${pageNote(x.paging)}`,
          kpis: [['Approved rules', x.summary.approved], ['Failing elements', x.summary.totalsAcrossApprovedRules.failed, 'warn'], ['Insufficient evidence', x.summary.totalsAcrossApprovedRules.insufficient], ['Stale results', x.summary.stale]].map(([label, value, tone]) => ({ label, value: String(value), tone: tone ?? null })),
          table: { columns: ['Rule', 'Title', 'State', 'Applicable', 'Passed', 'Failed', 'Insufficient'], rows: x.rules.map(r => [r.id, clip(r.title, 70), r.state, ...(r.latestAuthoritativeRun ? [r.latestAuthoritativeRun.totals.applicable, r.latestAuthoritativeRun.totals.passed, r.latestAuthoritativeRun.totals.failed, r.latestAuthoritativeRun.totals.insufficient].map(String) : ['—', '—', '—', '—'])]) },
          focus: x.rules.filter(r => r.latestAuthoritativeRun?.totals.failed).slice(0, 1).map(r => r.id), result_set: { label: 'rules', ids: x.rules.map(r => r.id) } };
      }
      if (tool === 'get_equipment') {
        if (x.note && !x.register?.length && !x.identifier && !x.confirmedGaps && x.total === undefined) return { ...base, presentation: 'missing', headline: 'No equipment schedules in this project', summary: x.note, missing: { known: x.note, missing: 'Processed equipment schedules.', checked: 'Equipment Intelligence', needed: 'Process the equipment schedules in Equipment.' } };
        if (x.total !== undefined) return { ...base, presentation: 'kpis', tone: x.coverage.missing || x.coverage.conflicting ? 'warn' : 'ok', headline: x.total === null ? `Not summed: ${x.unitCheck}` : `Total ${String(x.property).replace(/_/g, ' ')}: ${x.total} ${x.unit ?? ''} (${x.coverage.counted} of ${x.coverage.items} items)`,
          summary: `${x.coverage.statement}. ${x.method}.`, kpis: [['Total', x.total === null ? '—' : `${x.total} ${x.unit ?? ''}`.trim(), 'ok'], ['Counted', x.coverage.counted], ['Missing', x.coverage.missing, x.coverage.missing ? 'warn' : null], ['Conflicting', x.coverage.conflicting, x.coverage.conflicting ? 'bad' : null]].map(([label, value, tone]) => ({ label, value: String(value), tone: tone ?? null })),
          items: [...x.missing.map(m => ({ id: null, title: `${m.identifier}: not counted`, detail: clip(m.why, 240), tone: 'warn' })), ...x.conflicting.map(c => ({ id: null, title: `${c.identifier}: conflicting values, not counted`, detail: clip(c.values.join(' vs '), 240), tone: 'bad' })), ...x.counted.slice(0, 8).map(c => ({ id: null, title: `${c.identifier}: ${c.value} ${c.unit ?? ''}`, detail: clip(c.as.join('; '), 240) }))] };
        if (x.confirmedGaps) return { ...base, presentation: 'records', tone: x.confirmedGaps.length ? 'warn' : 'ok', headline: `${x.confirmedGaps.length} equipment gap${x.confirmedGaps.length === 1 ? '' : 's'} against approved rules, ${x.insufficientEvidence.length} with conflicting or unusable values`, summary: `${x.definitions} ${x.observations.paging.total} observation(s) are not gaps.`,
          items: [...x.confirmedGaps.map(g => ({ id: null, title: `${g.identifier}: ${g.expected}`, detail: clip(`${g.reason}${g.requirement ? ` · ${g.requirement}` : ''}`, 320), tone: 'bad' })), ...x.insufficientEvidence.map(g => ({ id: null, title: `${g.identifier}: ${g.expected} (insufficient evidence)`, detail: clip(g.reason, 320), tone: 'warn' })), ...x.observations.items.map(o => ({ id: null, title: `${o.identifier}: ${o.property} ${o.state} (observation)`, detail: `${o.file} · ${o.location}` }))] };
        if (x.identifier) return { ...base, presentation: 'status', tone: x.gaps.length || x.crossDocument.conflicts.length ? 'warn' : 'info', headline: `${x.identifier} · ${x.category ?? 'equipment'}`, summary: clip(`In ${x.records.length} schedule row${x.records.length === 1 ? '' : 's'}. IFC match: ${x.ifc.decision ? `${x.ifc.decision} (decision recorded)` : x.ifc.match}${x.ifc.elements.length ? ` (${x.ifc.elements.map(e => `${e.model} ${e.name ?? e.globalId}`).join(', ')})` : ''}. Next: ${x.nextAction}.`, 400),
          facts: [['Location', x.location], ['Cross-document link', x.crossDocument.link], ['Conflicts', x.crossDocument.conflicts.map(c => c.property).join(', ') || 'none'], ['Gaps', x.gaps.map(g => g.expected).join('; ') || 'none'], ['Schedule vs model', x.scheduleVsModel.map(c => `${c.property}: ${c.status}`).join('; ') || 'not compared']].filter(([, v]) => v).map(([label, value]) => ({ label, value: clip(value, 300) })),
          table: { columns: ['Schedule', 'Location', 'Values'], rows: x.records.map(r => [`${r.file} v${r.version}`, r.location, clip(r.values.map(v => `${v.property}: ${v.value ?? v.state}`).join('; '), 160)]) } };
        if (input.properties) return { ...base, presentation: 'table', tone: 'info', headline: `${x.properties.length} technical properties in the equipment schedules`, summary: 'How many schedule rows state each property (blank or unusable values are not stated values).',
          table: { columns: ['Property', 'Rows stating it', 'Blank / unusable', 'Schedules'], rows: x.properties.map(p => [String(p.property).replace(/_/g, ' '), String(p.stated), String(p.blankOrUnusable), p.schedules.join(', ')]) } };
        return { ...base, presentation: 'table', tone: 'info', headline: `${x.paging.total} equipment item${x.paging.total === 1 ? '' : 's'} in ${x.schedules.length} schedule${x.schedules.length === 1 ? '' : 's'}`, summary: `IFC match: ${Object.entries(x.summary.byIfcMatch).map(([k, v]) => `${v} ${k}`).join(', ')}.${pageNote(x.paging)}`,
          table: { columns: ['Equipment', 'Category', 'Schedules', 'IFC match', 'Complete', 'Gaps'], rows: x.register.map(r => [r.identifier, r.category ?? '', String(r.sources.length), r.ifc, r.completeness === null ? '—' : `${r.completeness}%`, String(r.gaps)]) } };
      }
      if (tool === 'get_model_findings') {
        if (!x.total) return { ...base, presentation: 'missing', headline: 'No model quality findings in this project', summary: 'No Model Audit findings and no failing approved rules.', missing: { known: 'No findings.', missing: 'Model audit results.', checked: 'get_model_findings', needed: 'A model audit register or approved rules with results.' } };
        return { ...base, presentation: 'records', tone: x.findings.length ? 'warn' : 'ok', headline: `${x.paging.total} ${x.filter === 'unresolved' ? 'unresolved ' : x.filter === 'superseded' ? 'superseded ' : ''}model finding${x.paging.total === 1 ? '' : 's'}${Object.keys(x.unresolvedByModel).length ? ` (${Object.entries(x.unresolvedByModel).map(([k, v]) => `${k} ${v}`).join(', ')})` : ''}`,
          summary: `${x.definitions}${x.superseded ? ` ${x.superseded} superseded finding(s) are not active defects.` : ''}${pageNote(x.paging)}`,
          items: x.findings.map(f => ({ id: f.id, title: clip(`${f.model ?? ''} ${f.revision ?? ''} · ${f.description}`, 170), tone: f.superseded ? null : 'warn', detail: clip([f.status, f.failing !== null ? `${f.failing} of ${f.applicable} failing` : null, f.expected ? `expected ${f.expected}` : null, f.actual ? `actual ${f.actual}` : null, f.owner, f.superseded ? 'superseded by a later reconciliation' : null, f.stale.length ? `stale: ${f.stale.join('; ')}` : null].filter(Boolean).join(' · '), 320) })),
          focus: x.findings.slice(0, 1).map(f => f.id), result_set: { label: 'model findings', ids: x.findings.map(f => f.id) } };
      }
      if (tool === 'search_documents') {
        if (x.documents) return { ...base, presentation: 'table', tone: 'info', headline: `${x.total} document${x.total === 1 ? '' : 's'} in the ACC register`, summary: `By CDE state: ${Object.entries(x.byCdeState).map(([k, v]) => `${v} ${k}`).join(', ')}.${pageNote(x.paging)}`,
          table: { columns: ['Document', 'Type', 'CDE state', 'Version', 'Content read'], rows: x.documents.map(d => [d.name, d.kind ?? '', d.cdeState ?? '', d.version === null ? '' : `V${d.version}`, d.contentRead.length ? 'yes' : 'metadata only']) } };
        if (input.byDocument && x.byDocument?.length) return { ...base, presentation: 'table', tone: x.completeMatch ? 'info' : 'warn', headline: `${x.byDocument.length} document${x.byDocument.length === 1 ? '' : 's'} ${x.completeMatch ? 'mention' : 'partly match'} “${x.query}”`, summary: x.note ?? `Searched ${x.searchedPassages} extracted passages from ${x.documentsWithContent} documents.`,
          table: { columns: ['Document', 'Version', 'Matching passages', 'First location', 'Excerpt'], rows: x.byDocument.slice(0, 15).map(d => [d.document, d.version ? `V${d.version}` : '', String(d.passages), d.firstLocation, clip(d.excerpt, 120)]) } };
        return x.passages.length ? { ...base, presentation: 'records', tone: x.completeMatch ? 'info' : 'warn', headline: `${x.paging.total} passage${x.paging.total === 1 ? '' : 's'} ${x.completeMatch ? 'mention' : 'partly match'} “${x.query}”`, summary: `${x.note ?? `Searched ${x.searchedPassages} extracted passages from ${x.documentsWithContent} documents.`}${pageNote(x.paging)}`,
          items: x.passages.map(p => ({ id: null, title: `${p.document}${p.version ? ` V${p.version}` : ''} · ${p.location}`, detail: clip(p.excerpt, 320) })) }
          : { ...base, presentation: 'missing', headline: `Nothing found for “${x.query}”`, summary: x.note, missing: { known: `${x.documentsWithContent} documents have extracted content.`, missing: `A passage about “${x.query}”.`, checked: 'search_documents', needed: 'Other words, or the document name.' } };
      }
      if (tool === 'get_document') {
        if (x.ambiguous) return { ...base, presentation: 'clarify', headline: 'Which document do you mean?', summary: 'Several documents match.', choices: x.candidates.map(n => ({ id: n, label: n, detail: 'document' })) };
        return { ...base, presentation: 'status', tone: x.newerVersionNotRead ? 'warn' : 'info', headline: x.document.name, summary: x.note ?? `${x.paging.total} extracted passage${x.paging.total === 1 ? '' : 's'}.${pageNote(x.paging)}`,
          facts: [['Folder', x.document.folder], ['CDE state', x.document.cdeState], ['Latest ACC version', x.document.latestAccVersion ? `V${x.document.latestAccVersion}` : null], ['Processed versions', x.versions.map(v => `${v.engine} V${v.version}${v.current ? ' (current)' : ''}`).join('; ') || 'none'], ['Newer version not read', x.newerVersionNotRead ? 'yes' : null]].filter(([, v]) => v).map(([label, value]) => ({ label, value: clip(value, 300) })),
          items: x.passages.map(p => ({ id: null, title: p.location, detail: clip(p.excerpt, 320) })) };
      }
      if (tool === 'get_information_delivery') {
        if (input.deliverable_id && x.deliverables.length === 1) {
          const d = x.deliverables[0];
          return { ...base, presentation: 'status', tone: d.progress === 'late' ? 'bad' : d.progress === 'at_risk' ? 'warn' : 'info', headline: `${d.id} · ${d.state}`, summary: clip(`${d.title}. ${x.definitions}`, 500),
            facts: [['Progress', String(d.progress).replace(/_/g, ' ')], ['Due', d.dueDate], ['Site need', d.siteNeedDate], ['Owner', d.owner], ['Current review', d.currentReview ? `${d.currentReview.revision}: ${d.currentReview.status}` : 'no review recorded'], ['ACC file', d.accFile ? `${d.accFile.name} V${d.accFile.version ?? '?'} (${d.accFile.cdeState ?? 'state not stated'})` : 'not mapped'], ['Needed by', d.neededBy.join(', ')]]
              .filter(([, v]) => v).map(([label, value]) => ({ label, value: clip(value, 300) })), focus: [d.id] };
        }
        return { ...base, presentation: 'records', tone: x.deliverables.some(d => /late|at_risk/.test(d.progress)) ? 'warn' : 'info', headline: `${x.paging.total} deliverable${x.paging.total === 1 ? '' : 's'}${input.status && input.status !== 'all' ? ` (${input.status.replace(/_/g, ' ')})` : ''}`, summary: `${x.definitions}${pageNote(x.paging)}`,
          items: x.deliverables.map(d => ({ id: d.id, title: clip(`${d.id} · ${d.title}`, 160), tone: d.progress === 'late' ? 'bad' : d.progress === 'at_risk' ? 'warn' : null,
            detail: clip([d.state, `progress: ${String(d.progress).replace(/_/g, ' ')}`, d.dueDate ? `due ${d.dueDate}` : null, d.siteNeedDate ? `site need ${d.siteNeedDate}` : null, d.currentReview ? `review ${d.currentReview.revision}: ${d.currentReview.status}` : 'no review', d.owner, d.neededBy.length ? `needed by ${d.neededBy.join(', ')}` : null].filter(Boolean).join(' · '), 320) })),
          focus: x.deliverables.slice(0, 1).map(d => d.id), result_set: { label: 'deliverables', ids: x.deliverables.map(d => d.id) } };
      }
      if (tool === 'trace_dependencies') {
        const row = (e, dir) => ({ id: dir === 'up' ? e.to : e.from, title: clip(`${dir === 'up' ? 'needs' : 'needed by'} ${dir === 'up' ? e.to : e.from}${e.relation ? ` (${e.relation})` : ''}`, 140), tone: e.unconfirmed ? 'warn' : null, detail: clip(`depth ${e.depth} · ${e.source} · ${e.validation}${e.unconfirmed ? ' · UNCONFIRMED' : ''}`, 200) });
        const items = [...(x.upstream?.edges ?? []).map(e => row(e, 'up')), ...(x.downstream?.edges ?? []).map(e => row(e, 'down'))].slice(0, 12);
        const ids = [...(x.upstream?.nodes ?? []), ...(x.downstream?.nodes ?? [])].map(n => n.id).filter(id => !String(id).startsWith('IFC'));
        return { ...base, presentation: 'records', tone: 'info', headline: `${x.start.id}: ${x.upstream?.nodes.length ?? 0} upstream, ${x.downstream?.nodes.length ?? 0} downstream (depth ${x.depth})`, summary: `${x.start.title}${x.start.status ? ` (${x.start.status})` : ''}. ${x.note}${x.cycles.length ? ` Cycles: ${x.cycles.join(', ')}.` : ''}`,
          items: items.map(i => ({ ...i, id: ids.includes(i.id) ? i.id : null })), focus: [x.start.id], result_set: { label: `dependencies of ${x.start.id}`, ids } };
      }
      if (tool === 'query_model') {
        if (x.resolved === false) return { ...base, presentation: 'missing', headline: `No storey “${x.storey}” could be matched`, summary: x.note, missing: { known: (x.modelStoreys ?? []).map(m => `${m.model}: ${m.storeys.join(', ')}`).join(' | '), missing: `A storey confirmed as ${x.storey}.`, checked: 'query_model (model storeys, validated aliases)', needed: 'Use a storey name from the model, or validate the alias in Knowledge.' } };
        if (!x.models.length) return { ...base, presentation: 'missing', headline: 'No converted models', summary: x.note, missing: { known: x.note, missing: 'Converted IFC models.', checked: 'query_model', needed: 'Convert the models in Models.' } };
        return { ...base, presentation: 'table', tone: x.storeyNotResolvedIn ? 'warn' : 'info', headline: `${x.counts.elements} element${x.counts.elements === 1 ? '' : 's'}${x.filter.ifcClass ? ` of ${x.filter.ifcClass}` : ''}${x.filter.storey ? ` on ${x.filter.storey}` : ''}${x.filter.property ? ` with ${x.filter.property.name} ${x.filter.property.condition}` : ''}${input.group_by === 'storey' ? ' by storey' : input.group_by === 'model' ? ' by model' : ''}`,
          summary: clip(`In ${x.models.map(m => `${m.code} V${m.version}`).join(', ')}; ${x.counts.withGeometry === x.counts.elements ? 'all have geometry' : `${x.counts.withGeometry} with geometry`}. ${x.filter.storeyBasis ? `${x.filter.storeyBasis}. ` : ''}${x.storeyNotResolvedIn ? `Not counted: ${x.storeyNotResolvedIn.map(m => m.model).join(', ')} (no storey with that name, level number or elevation). ` : ''}`, 600),
          table: { columns: ['Group', 'Elements', 'With geometry', 'Mapped'], rows: x.groups.slice(0, 15).map(g => [g.key, String(g.count), String(g.withGeometry), String(g.mapped)]) } };
      }
      if (tool === 'get_versions') {
        const rows = [...(x.models ?? []).map(m => [`${m.code} model`, `V${m.convertedVersion}`, m.latestAccVersion ? `V${m.latestAccVersion}` : '—', m.current ? 'current' : 'newer version in ACC']), ...(x.documents ?? []).filter(d => d.current).slice(0, 12).map(d => [`${d.name} (${d.engine})`, `V${d.version}`, d.latestAccVersion ? `V${d.latestAccVersion}` : '—', d.newerNotRead ? 'newer version not read' : d.changes ? clip(JSON.stringify(d.changes).replace(/[{}"[\]]/g, ' '), 120) : 'current'])];
        const stale = x.staleResults ?? [];
        const changed = (x.documents ?? []).filter(d => d.current && d.changes && (Array.isArray(d.changes.added) ? d.changes.added.length + d.changes.removed.length + d.changes.changed.length : d.changes.added + d.changes.changed + d.changes.removed));
        const cnt = c => (Array.isArray(c.added) ? `${c.added.length} added, ${c.removed.length} removed, ${c.changed.length} changed` : `${c.added} added, ${c.changed} changed, ${c.removed} removed`);
        if (/\b(previous|earlier|older|last) version|\bcompare\b/i.test(q) && (x.models ?? []).length && (x.models ?? []).every(m => (m.convertedVersion ?? 1) <= 1) && !changed.length) return { ...base, presentation: 'missing', tone: 'info', headline: 'No earlier model version to compare',
          summary: `Each converted model is at its first version (${x.models.map(m => `${m.code} V${m.convertedVersion}`).join(', ')}), so there is nothing to compare; no historical geometry exists and none is shown. ${x.note}`, missing: { known: 'The current versions.', missing: 'An earlier converted version.', checked: 'get_versions', needed: 'A newer version in ACC, converted, would make the version history available.' }, components: [] };
        return { ...base, presentation: stale.length && !rows.length ? 'records' : 'table', tone: stale.length || (x.models ?? []).some(m => !m.current) ? 'warn' : 'ok', headline: changed.length === 1 && (x.documents ?? []).filter(d => d.current).length <= 2 ? `${changed[0].name} V${changed[0].version}: ${cnt(changed[0].changes)} since V${changed[0].version - 1}` : input.scope === 'stale_results' ? `${x.staleCount} stale result${x.staleCount === 1 ? '' : 's'}` : `${(x.models ?? []).filter(m => !m.current).length} model(s) behind ACC, ${(x.documents ?? []).filter(d => d.newerNotRead).length} document(s) with a newer version not read${x.staleCount ? `, ${x.staleCount} stale result(s)` : ''}`,
          summary: x.note, table: rows.length ? { columns: ['Item', 'Processed', 'Latest in ACC', 'State / changes'], rows } : null,
          items: [...(x.documents ?? []).filter(d => d.current && d.changes && (d.changes.changed?.length || d.changes.added?.length || d.changes.removed?.length)).map(d => ({ id: null, title: `${d.name} V${d.version}: changes from the previous version`,
            detail: clip(Array.isArray(d.changes.changed) ? [d.changes.added.length ? `added ${d.changes.added.join(', ')}` : null, d.changes.removed.length ? `removed ${d.changes.removed.join(', ')}` : null, ...d.changes.changed].filter(Boolean).join(' · ') : `${d.changes.added} added, ${d.changes.changed} changed, ${d.changes.removed} removed requirement statement(s)`, 400) })),
            ...stale.slice(0, 10).map(z => ({ id: z.id, title: `${z.id} · ${z.title}`, detail: clip(`${z.kind}: ${z.why.join('; ')}`, 240), tone: 'warn' }))] };
      }
      if (tool === 'get_governance') {
        if (x.procedures) return x.procedures.length ? { ...base, presentation: 'table', tone: 'info', headline: `${x.procedures.length} communication / escalation procedure${x.procedures.length === 1 ? '' : 's'}`, summary: 'As documented in the project\'s communication rules.', table: { columns: ['Trigger', 'When', 'First contact', 'Escalation'], rows: x.procedures.map(p => [p.trigger, p.when, p.firstContact, p.escalation]) } }
          : { ...base, presentation: 'missing', headline: 'No procedures documented', summary: x.note, missing: { known: x.note, missing: 'Communication or escalation rules.', checked: 'get_governance', needed: 'A governance document with escalation rules.' } };
        if (x.roles) return { ...base, presentation: 'table', tone: 'info', headline: `${x.paging.total} project role${x.paging.total === 1 ? '' : 's'}`, summary: `Roles named in the project's documents and registers.${pageNote(x.paging)}`, table: { columns: ['Role', 'Contact status', 'People', 'Simulated'], rows: x.roles.map(r => [r.role, r.contactStatus, String(r.people), yes(r.simulated)]) } };
        if (x.perspectives) return { ...base, presentation: 'table', tone: 'info', headline: 'Workspace perspective mappings', summary: x.user ?? '', table: { columns: ['Perspective', 'State', 'Project roles'], rows: x.perspectives.map(p => [p.perspective, p.state, (p.confirmed.length ? p.confirmed : p.suggested).join(', ') || '—']) } };
        const rows = [...x.ruleDecisions.map(d => [`rule ${d.rule} v${d.version}`, d.status, d.by ?? '—', String(d.at ?? '').slice(0, 10), clip(d.note ?? '', 100)]), ...x.equipmentDecisions.map(d => [`equipment ${d.kind} ${d.id}`, d.status, d.by ?? '—', String(d.at ?? '').slice(0, 10), clip(d.note ?? '', 100)])];
        return { ...base, presentation: rows.length ? 'table' : 'short', tone: 'info', headline: `${rows.length} recorded decision${rows.length === 1 ? '' : 's'} on rules and equipment`, summary: `${x.note} Knowledge decisions: ${Object.entries(x.knowledgeDecisions).map(([k, v]) => `${v} ${k.replace(/_/g, ' ')}`).join(', ') || 'none'}.`, table: rows.length ? { columns: ['Item', 'Status', 'By', 'When', 'Note'], rows: rows.slice(0, 20) } : null };
      }
      if (tool === 'get_data_quality') {
        const p = x.records?.byProvenance ?? {}; const tot = x.records?.total ?? 0;
        const sim = (p.SIMULATED_WORKFLOW ?? 0) + (p.SYNTHETIC ?? 0) + (p.SYNTHETIC_DEMO ?? 0);
        return { ...base, presentation: 'kpis', tone: sim ? 'warn' : 'info', headline: `${tot} records: ${sim} simulated or synthetic, ${tot - sim} from documents, models or computed`, summary: x.note,
          kpis: [['Records', tot], ['Simulated / synthetic', sim, sim ? 'warn' : null], ['Unconfirmed relationships', x.relationships?.byValidation?.ai_suggested ?? 0, 'warn'], ['Activities without model mapping', (x.models?.activities ?? 0) - (x.models?.activitiesWithConfirmedModelMapping ?? 0)], ['Documents metadata only', x.documents?.metadataOnly ?? 0]].map(([label, value, tone]) => ({ label, value: String(value), tone: tone ?? null })),
          facts: [['By provenance', Object.entries(p).map(([k, v]) => `${k}: ${v}`).join(', ')], ['Relationships', Object.entries(x.relationships?.byValidation ?? {}).map(([k, v]) => `${k}: ${v}`).join(', ')], ['Requirements', x.requirements?.current ? `${x.requirements.current} current; ${Object.entries(x.requirements.byReviewStatus).map(([k, v]) => `${v} ${k}`).join(', ')}` : 'none'], ['Equipment rows', x.equipment?.rows ? String(x.equipment.rows) : 'none']].map(([label, value]) => ({ label, value: clip(value, 300) })) };
      }
      return { ...base, presentation: 'short', headline: 'Result', summary: clip(JSON.stringify(x), 400) };
    }
    function clarify(choices) { return { ...base, presentation: 'clarify', tone: 'info', headline: 'Which one do you mean?', summary: 'Several records match.', choices: choices.map(c => ({ id: c.id, label: `${c.id} · ${clip(c.title, 100)}`, detail: c.kind })) }; }
    function noEntity(what) { return { ...base, presentation: 'missing', tone: 'info', headline: `No ${what} found for this question`, summary: '', missing: { known: refs.length ? `Records referred to: ${refs.join(', ')}.` : 'No record is in focus.', missing: `The ${what} the question is about.`, checked: calls.map(c => c.tool).join(', ') || 'the conversation state', needed: 'Name the record or select it on screen.' } }; }

    const known = new Set([...entitiesSeen.keys(), ...conversation.entities.map(e => e.id)]);
    const fe = (a.focus ?? []).filter(id => known.has(id)).map(id => ({ id, kind: kindOf(id), title: entitiesSeen.get(id)?.title ?? conversation.entities.find(e => e.id === id)?.title ?? null }));
    const usedRefs = [...new Set(sources.map(s => s.ref))];
    let pick = actions.filter(x => !a.focus?.length || !x.recordId || a.focus.includes(x.recordId) || x.type !== 'navigate');
    // an explicit visual command runs its first visual action automatically (decided here from the question, not by a model)
    const autoAct = pick.find(x => x.auto);
    pick = [...new Map([...(autoAct ? [autoAct] : []), ...pick.filter(x => x !== autoAct)].map(x => [`${x.type}|${x.label}`, x])).values()].slice(0, 4); // no repeated actions
    for (const x of pick) if (x !== autoAct) x.auto = false;
    // the components of the lookups this answer used (primary ones, at most three); they replace the plain table / KPIs, never repeat them
    const comps = a.noComponents ? [] : [...new Map((a.components ?? components.filter(c => c.primary)).map(c => [`${c.type}|${c.title}`, c])).values()].slice(-3);
    const has = t => comps.some(c => t.includes(c.type));
    const out = {
      presentation: a.presentation, headline: a.headline, tone: a.tone, summary: a.summary, facts: a.facts, components: comps,
      items: has(['table', 'property_comparison', 'timeline', 'dependency_graph', 'version_history']) || (has(['model_selection']) && (a.items ?? []).length === 1) ? [] : a.items, table: has(['table', 'property_comparison', 'version_history']) ? null : a.table,
      kpis: has(['metric_group', 'readiness_distribution']) ? [] : a.kpis, next_action: a.next_action, choices: a.choices, missing: a.missing,
      follow_ups: a.follow_ups?.length ? a.follow_ups : a.result_set ? ['Why is it blocked?', 'Who is responsible for these?'] : [], actions: pick, refs: usedRefs,
      sources: sources.slice(0, 14), focus_entities: fe, result_set: a.result_set?.ids?.length ? { label: a.result_set.label, ids: a.result_set.ids.filter(id => known.has(id)) } : null,
      grounded: ['clarify', 'refusal', 'missing'].includes(a.presentation) || usedRefs.length > 0, lookups: calls.length, mode: 'direct',
      investigation: { lookups: calls.length, rounds: calls.length ? 1 : 0, tools: [...new Set(calls.filter(c => c.ok).map(c => c.tool))], failed: calls.filter(c => !c.ok).length },
      notice: 'Direct lookup: the AI model is unavailable, so this answer was assembled from the platform\'s lookups without language understanding.',
      entitiesSeen: [...entitiesSeen.values()].slice(0, 40),
      responsibilities: calls.filter(c => c.ok && c.tool === 'get_responsibilities').map(c => ({ record: c.input.record_id, role: (c.entities.find(e => e.startsWith('role:')) ?? '').slice(5) })).filter(r => r.role),
      draft: calls.filter(c => c.ok && c.tool === 'prepare_draft').map(c => ({ type: c.input.draft_type, recordId: c.input.record_id })).at(-1) ?? null,
    };
    out.display = { ...out, entitiesSeen: undefined, responsibilities: undefined };
    return { answer: out, trace: { calls, rounds: 0, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, model: 'direct lookup (no AI model)' } };
  };
}
