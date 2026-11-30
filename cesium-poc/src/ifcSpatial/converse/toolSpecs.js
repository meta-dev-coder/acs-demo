/**
 * The tools Claude may call in Seagirt's Ask the Twin conversations: one list, shared by the server (which sends
 * it to Claude and refuses any other tool name) and the page (which runs the tools and validates their arguments
 * against the same schemas). Pure data and a small validator; no DOM, no Node APIs.
 *
 * Every tool reads the loaded IFC model, its status, the electrical engines or the map. None writes project data,
 * sends email or switches anything. `effect` says what a call changes: 'none' (reads), 'view' (the map or the
 * panel), 'artifact' (a generated file or draft kept with the conversation).
 */

const ASSET_ID = { type: 'string', maxLength: 40, description: 'An asset id from the model, for example TX-M1 or STS-05.' };
const ASSET_IDS = (max = 60) => ({ type: 'array', items: ASSET_ID, maxItems: max });
const SCOPE = {
  type: 'string', enum: ['selected_area', 'terminal'],
  description: 'selected_area: only assets inside the area the user drew (when one is selected). terminal: the whole terminal.',
};
const STATUS = { type: 'string', enum: ['POWERED', 'DEGRADED', 'NO_POWER', 'OFFLINE', 'UNKNOWN'] };

export const TOOL_SPECS = Object.freeze([
  {
    name: 'find_assets', effect: 'none', timeoutMs: 4000,
    description: 'Find assets in the loaded model by type, status, text (id or name, typos tolerated) and scope. Use it for "which…", "show me…", lists, and to resolve an asset the user names loosely ("the main transformer", "crane five"). Returns ids, names, types, status and zone; at most `limit` items plus the total.',
    input_schema: {
      type: 'object', additionalProperties: false,
      properties: {
        text: { type: 'string', maxLength: 80, description: 'Words to match against asset ids and names.' },
        types: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 32 }, description: 'Asset types, for example TRANSFORMER, CRANE, SWITCHGEAR, SUBSTATION, CIRCUIT_BREAKER, FEEDER, LIGHTING_CIRCUIT, BUILDING, UTILITY_SUPPLY, SWITCH, JUNCTION_BOX, OTHER_LOAD. get_overview lists the types the model has.' },
        statuses: { type: 'array', maxItems: 4, items: STATUS },
        scope: SCOPE,
        collectionId: { type: 'string', maxLength: 8, description: 'Only assets of this collection from the app context (C1, C2…), for "which of these…".' },
        limit: { type: 'integer', minimum: 1, maximum: 60 },
      },
    },
  },
  {
    name: 'get_overview', effect: 'none', timeoutMs: 3000,
    description: 'The model at a glance for a scope: asset counts by type, operational status counts (powered, degraded, no power, unknown), active alerts, the substations and facilities the IFC groups, and the selected area if any. Use it for "how many…", "is everything working", and to learn which asset types exist.',
    input_schema: { type: 'object', additionalProperties: false, properties: { scope: SCOPE } },
  },
  {
    name: 'get_asset', effect: 'none', timeoutMs: 3000,
    description: 'One asset in detail: name, type, operational status and where it comes from, zone, location, electrical role, its direct connections, the linked ACC documents (titles only), and recorded properties.',
    input_schema: { type: 'object', additionalProperties: false, required: ['assetId'], properties: { assetId: ASSET_ID } },
  },
  {
    name: 'trace_supply', effect: 'none', timeoutMs: 4000,
    description: 'Where an asset gets its electricity: the supply chain from the source to the asset, how much of it the IFC verifies (connections with a direction) and alternative routes that need a normally-open device closed. Electrical facts from the model, never from proximity.',
    input_schema: { type: 'object', additionalProperties: false, required: ['assetId'], properties: { assetId: ASSET_ID } },
  },
  {
    name: 'check_supply_relationship', effect: 'none', timeoutMs: 4000,
    description: 'Whether one asset supplies another: physical connection, modeled supply direction, and whether the direction is established in the IFC.',
    input_schema: { type: 'object', additionalProperties: false, required: ['fromId', 'toId'], properties: { fromId: ASSET_ID, toId: ASSET_ID } },
  },
  {
    name: 'get_downstream', effect: 'none', timeoutMs: 4000,
    description: 'What an asset supplies: the assets downstream of it in normal service, optionally only some types.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['assetId'],
      properties: { assetId: ASSET_ID, types: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 32 } } },
    },
  },
  {
    name: 'show_on_map', effect: 'view', timeoutMs: 3000,
    description: 'Change the map: highlight a set of assets, fly to one asset, frame a set, show an asset\'s supply path, or clear the highlights. Never clears a selected area or a running simulation.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['action'],
      properties: {
        action: { type: 'string', enum: ['highlight', 'focus', 'frame', 'supply_path', 'clear'] },
        assetIds: ASSET_IDS(120),
        label: { type: 'string', maxLength: 60, description: 'What the highlighted set is, for the map chip ("degraded assets").' },
      },
    },
  },
  {
    name: 'give_answer', effect: 'view', timeoutMs: 1000, final: true,
    description: 'Finish the turn with the answer shown to the user. Call it exactly once, last. Write plainly and briefly; state limitations; never claim anything a tool did not return.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['message'],
      properties: {
        message: { type: 'string', maxLength: 2400, description: 'The answer, in plain language. Short paragraphs; no headings, no JSON.' },
        responseType: { type: 'string', enum: ['CONVERSATIONAL_ANSWER', 'ASSET_COLLECTION', 'ASSET_DETAILS', 'AREA_SUMMARY', 'ELECTRICAL_SUPPLY_PATH', 'ELECTRICAL_RELATIONSHIP', 'PARTIAL_ANSWER', 'DATA_UNAVAILABLE'] },
        assetIds: { ...ASSET_IDS(120), description: 'The assets the answer is about; they are listed under the answer and can be shown on the map.' },
        collectionLabel: { type: 'string', maxLength: 60, description: 'A short name for that set ("cranes without power"); it becomes a collection the next turns can refer to.' },
        limitations: { type: 'array', maxItems: 4, items: { type: 'string', maxLength: 240 } },
        followUps: { type: 'array', maxItems: 3, items: { type: 'string', maxLength: 90 }, description: 'Next questions the user is likely to ask, phrased as the user would.' },
      },
    },
  },
  {
    name: 'use_twin_feature', effect: 'view', timeoutMs: 1000, final: true,
    description: 'Finish the turn by handing it to one of the twin\'s built-in features, which shows its own full answer: generated reports (PDF and Excel), email drafts for a report, ACC document and inspection analysis (defects, corrective actions, history, specifications, replacement readiness), maintenance assessments, outage simulations, alternate supply, IFC version comparison, and questions about the selected area. Write `question` as one complete, explicit request with every reference resolved to ids, types and statuses from the conversation, for example "Prepare a report of all transformers requiring inspection", "Draft an email of this report to the electrical maintenance team", "What needs to be fixed on TX-M2?", "What happens if TX-2 goes offline?", "Which assets in this area are degraded?".',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['feature', 'question'],
      properties: {
        feature: { type: 'string', enum: ['report', 'email', 'documents', 'maintenance', 'outage', 'alternate_supply', 'version_comparison', 'selected_area', 'other'] },
        question: { type: 'string', maxLength: 300 },
        note: { type: 'string', maxLength: 200, description: 'One short sentence shown above the feature\'s answer, when the user should know how the request was read.' },
      },
    },
  },
  {
    name: 'ask_clarification', effect: 'view', timeoutMs: 1000, final: true,
    description: 'Finish the turn by asking one short question, only when the request is ambiguous and a wrong guess would change the result. Offer the real options (asset ids from a tool result, or choices).',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['question'],
      properties: {
        question: { type: 'string', maxLength: 300 },
        options: { type: 'array', maxItems: 6, items: { type: 'object', additionalProperties: false, required: ['label'], properties: { label: { type: 'string', maxLength: 60 }, assetId: ASSET_ID } } },
      },
    },
  },
]);

export const TOOL_NAMES = new Set(TOOL_SPECS.map(t => t.name));
export const FINAL_TOOLS = new Set(TOOL_SPECS.filter(t => t.final).map(t => t.name));
export const specOf = name => TOOL_SPECS.find(t => t.name === name) ?? null;

/** The tool list as the Claude API takes it. */
export const apiTools = () => TOOL_SPECS.map(({ name, description, input_schema }) => ({ name, description, input_schema }));

/**
 * Validate `value` against the JSON-schema subset these specs use (object, array, string, integer, number,
 * boolean, enum, required, additionalProperties: false, maxItems, maxLength, minimum, maximum).
 * @returns {string[]} problems; empty when valid
 */
export function validateArgs(schema, value, path = 'input') {
  const out = [];
  const t = schema.type;
  if (t === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${path} must be an object`];
    for (const key of schema.required ?? []) if (value[key] === undefined) out.push(`${path}.${key} is required`);
    for (const [key, v] of Object.entries(value)) {
      const sub = schema.properties?.[key];
      if (!sub) { if (schema.additionalProperties === false) out.push(`${path}.${key} is not allowed`); continue; }
      out.push(...validateArgs(sub, v, `${path}.${key}`));
    }
  } else if (t === 'array') {
    if (!Array.isArray(value)) return [`${path} must be an array`];
    if (schema.maxItems != null && value.length > schema.maxItems) out.push(`${path} has more than ${schema.maxItems} items`);
    value.forEach((v, i) => out.push(...validateArgs(schema.items ?? {}, v, `${path}[${i}]`)));
  } else if (t === 'string') {
    if (typeof value !== 'string') return [`${path} must be a string`];
    if (schema.maxLength != null && value.length > schema.maxLength) out.push(`${path} is longer than ${schema.maxLength}`);
  } else if (t === 'integer' || t === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value) || (t === 'integer' && !Number.isInteger(value))) return [`${path} must be ${t === 'integer' ? 'an integer' : 'a number'}`];
    if (schema.minimum != null && value < schema.minimum) out.push(`${path} is below ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) out.push(`${path} is above ${schema.maximum}`);
  } else if (t === 'boolean') {
    if (typeof value !== 'boolean') return [`${path} must be true or false`];
  }
  if (schema.enum && !schema.enum.includes(value)) out.push(`${path} must be one of ${schema.enum.join(', ')}`);
  return out;
}
