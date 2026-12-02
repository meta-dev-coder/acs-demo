/**
 * Asset type registry — what the explorer knows about each dataset.
 *
 * Adding a corridor asset type should mean adding an entry here plus a source that feeds normalized
 * records into the store. It should not mean another carousel, another card, another details panel.
 *
 * Every accessor is defensive about missing source fields on purpose: these datasets are FDOT
 * extracts and a live feed, and they genuinely disagree about which fields exist. A field that is
 * absent is reported as absent — nothing here invents a value to fill a row.
 */
import { corridorPositionOf } from './corridorPosition.js';
// `field` resolves a DataConnect row's own columns, which live under raw.attributes.
import { field } from '../maintenance/maintenanceRecords.js';
import { clearedAtLabel, clearedDateKey, LIVE_EVENT_LABELS } from '../liveEventsData.js';
import { EQUIPMENT_TYPES, NOT_AVAILABLE, NOT_CONNECTED, sideLabel } from '../tolling/gantryEquipment.js';
import { formatDate, healthLabel, statusPresentation, SYNTHETIC_EXPLANATION, SYNTHETIC_LABEL,
  syntheticProvenance } from '../tolling/gantryEquipmentSynthetic.js';
import EVENT_FIELDS from '../../../../config/liveDc/eventFields.json' with { type: 'json' };

/** Framing for the close inspection view, per type. Replaces per-layer magic numbers. */
export const ASSET_CAMERA_PRESETS = Object.freeze({
  // An overhead gantry is read from slightly below its own height, looking along the road.
  gantry: Object.freeze({ rangeM: 78, pitchDeg: -16, useModelHeading: true }),
  // The tolling gantries are structures over the carriageway, read from the same distance as a
  // placed gantry model — but from the ground geometry, since these records carry no heading.
  // A toll gantry that stands at a placed model is framed exactly as that model is — same
  // distance, same pitch, and from the side the model records rather than from due north.
  tollGantry: Object.freeze({ rangeM: 78, pitchDeg: -16, useModelHeading: true }),
  // A single antenna or camera on the gantry: metres across, so the close view is metres away
  // and nearly level with it rather than looking down on the span.
  // A single antenna or camera on the gantry. `selection` overrides the shared 420 m "moderate
  // look": at 420 m the part is a pixel, so choosing one from the inventory showed nothing.
  gantryEquipment: Object.freeze({ rangeM: 12, pitchDeg: -8, useModelHeading: true,
    selection: Object.freeze({ rangeM: 26, pitchDeg: -10 }) }),
  expressGantry: Object.freeze({ rangeM: 90, pitchDeg: -18 }),
  // A camera is a small object on a pole: closer, and a little steeper to see what it overlooks.
  camera: Object.freeze({ rangeM: 46, pitchDeg: -22 }),
  // A light is a pole-top fixture: close enough to pick out the pole, as for a camera.
  lighting: Object.freeze({ rangeM: 55, pitchDeg: -24 }),
  // Maintenance records are shown at the asset they belong to, framed like that asset.
  workOrder: Object.freeze({ rangeM: 70, pitchDeg: -26 }),
  ticket: Object.freeze({ rangeM: 70, pitchDeg: -26 }),
  task: Object.freeze({ rangeM: 70, pitchDeg: -26 }),
  incidentRecord: Object.freeze({ rangeM: 90, pitchDeg: -28 }),
  inspection: Object.freeze({ rangeM: 70, pitchDeg: -26 }),
  damagedAsset: Object.freeze({ rangeM: 70, pitchDeg: -26 }),
  // A demo case is drawn at its source incident, so it is framed as an incident is.
  acsDemoCase: Object.freeze({ rangeM: 90, pitchDeg: -28 }),
  // A bridge is an extended structure, so its span drives the distance rather than a fixed range.
  // The multiplier is generous on purpose: Cesium's default range just fits a sphere head-on, and
  // at a -28° pitch that leaves the far end of a long span off screen.
  bridge: Object.freeze({ rangeM: 220, pitchDeg: -28, useGeometryExtent: true, extentMultiplier: 3.6 }),
});

/** A moderate look at a selection — deliberately gentler than an inspection. */
export const SELECTION_FOCUS = Object.freeze({ rangeM: 420, pitchDeg: -35 });

const text = value => {
  const string = value == null ? '' : String(value).trim();
  return string && string.toUpperCase() !== 'N/A' ? string : null;
};
const number = value => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : null);

/** Midpoint of a bridge's begin/end posts; either post alone if only one is present. */
export function bridgeMilepost(properties) {
  const begin = number(properties?.begin_post), end = number(properties?.end_post);
  if (begin != null && end != null) return (begin + end) / 2;
  return begin ?? end;
}

/**
 * A lighting record's details. The DataConnect registry fills some columns for part of the lighting
 * inventory and leaves others empty for all of it: the first kind always gets a row, with — where
 * this record has no value, and the second kind only appears if a record ever carries it. Nothing is
 * filled in that the record does not say.
 */
const LIGHTING_FIELDS = Object.freeze([
  ['System class', 'System Class'], ['Location category', 'Location Category'],
  ['Description', 'Asset Description'], ['Notes', 'Notes'],
]);

/**
 * What a lighting record's `Segment` column actually holds. DataConnect uses the one column for
 * different things depending on the inventory the record came from:
 *   Roadway records — the corridor section:              "Central-West Segment"
 *   ITS records     — pole code plus lighting zone:      "A-6 -21-Z2 - Zone Z2"
 *   bridge lighting — the FDOT bridge number:            "860384"
 *   the rest        — a pole or structure code:          "A1 5-Z6", "86S652"
 * Showing all of them as "segment" put "Central-West Segment" and "Zone Z2" side by side for the
 * same pole, as if they disagreed. Each is labelled for what it is; the value is the record's own
 * text, never derived from the ID or the coordinates.
 */
export function lightingPlace(record) {
  const segment = text(record?.Segment);
  if (!segment) return null;
  if (/^(West|Central-West|Central|East) Segment$/.test(segment)) return { label: 'Corridor section', value: segment, card: segment };
  const zone = / - Zone (Z\d+)$/.exec(segment);
  if (zone) return { label: 'Pole / zone', value: segment, card: `Lighting zone ${zone[1]}` };
  if (/^\d{6}$/.test(segment)) return { label: 'Bridge', value: segment, card: `Bridge ${segment}` };
  return { label: 'Pole / structure', value: segment, card: segment };
}
const LIGHTING_SPARSE_FIELDS = Object.freeze([
  ['Parent asset', 'Parent Asset ID'], ['Segment ID', 'Segment ID'], ['Status', 'Status'],
  ['Criticality', 'Criticality'], ['Install date', 'Instal Date'], ['Event date', 'Event Date (extracted)'],
]);
export function lightingDetails(record, asset) {
  return [
    ['Asset ID', asset.id],
    ['Lighting type', text(record['Asset Category']) ?? '—'],
    ['Latitude', asset.coordinates ? asset.coordinates.latitude.toFixed(6) : '—'],
    ['Longitude', asset.coordinates ? asset.coordinates.longitude.toFixed(6) : '—'],
    (place => (place ? [place.label, place.value] : ['Segment', '—']))(lightingPlace(record)),
    ...LIGHTING_FIELDS.map(([label, field]) => [label, text(record[field]) ?? '—']),
    ...LIGHTING_SPARSE_FIELDS.map(([label, field]) => [label, text(record[field])]),
    ['Source', 'DataConnect asset registry'],
  ];
}

/**
 * A maintenance record's details: what the record's own DataConnect class carries, in the order an
 * operator reads it. detailRows() drops anything absent, and a record the map cannot place says so
 * rather than pretending to a position.
 */
/** Labels of the SDNA Live Events enrichment fields (item.related.sdna), in display order. */
export const LIVE_EVENT_DETAIL_LABELS = Object.freeze(Object.fromEntries(EVENT_FIELDS.enrichmentFields.map(entry => [entry.name, entry.label])));
// Injuries and fatalities already have incident rows of their own.
const liveEventRows = item => (item.related?.sdna
  ? Object.entries(LIVE_EVENT_DETAIL_LABELS).filter(([name]) => name !== 'injuries' && name !== 'fatalities')
    .map(([name, label]) => [label, item.related.sdna[name]])
  : []);

const MAINTENANCE_ROWS = Object.freeze({
  WORK_ORDER: item => [
    ['Status', item.status], ['Priority', item.priority], ['Work type', item.title],
    ['Repair category', item.related?.repairCategory],
    ['Opened', maintenanceDate(item.createdDate)], ['Closed', maintenanceDate(item.closedDate)],
    ['Ticket', item.related?.ticketId], ['Task', item.related?.taskId],
  ],
  TICKET: item => [
    ['Status', item.status], ['Priority', item.priority], ['Issue', item.title],
    ['Category', item.related?.issueCategory], ['Reported by', item.related?.sourceSignal],
    ['Opened', maintenanceDate(item.createdDate)],
  ],
  TASK: item => [
    ['Status', item.status], ['Task type', item.title], ['Assigned team', item.related?.assignedTeam],
    ['Ticket', item.related?.ticketId], ['Date', maintenanceDate(item.createdDate)],
  ],
  INCIDENT: item => [
    ['Status', item.status], ['Type', item.title], ['Event type', item.related?.eventLabel],
    ['Date', maintenanceDate(item.createdDate)], ['Cleared', maintenanceDate(item.closedDate)],
    ['Lane impact', item.related?.laneImpact],
    ['Injuries', item.related?.injuries], ['Fatalities', item.related?.fatalities == null ? null : String(item.related.fatalities)],
    ['Lane closure', item.related?.laneClosure], ['Root cause', item.related?.rootCause],
    ...liveEventRows(item),
  ],
  INSPECTION: item => [
    ['Result', item.status], ['Risk rating', item.priority == null ? null : `${item.priority} of 5`],
    ['Form', item.title], ['Inspection ref', item.related?.inspectionRef], ['Inspector', item.related?.inspector],
    ['Recommended action', item.related?.recommendedAction], ['Risk reason', item.related?.riskReason],
    ['Date', maintenanceDate(item.createdDate)],
  ],
  ASSET_STATUS: item => [
    ['Status', item.status], ['Damaged', maintenanceDate(item.createdDate)], ['Inspection', item.related?.inspectionId],
  ],
});

export function maintenanceDetails(item) {
  if (!item) return [];
  const place = item.locationSource === 'asset' ? `From asset ${item.assetId}`
    : item.locationSource === 'record' ? 'From the record'
      : 'Location unavailable';
  return [
    ...(MAINTENANCE_ROWS[item.type]?.(item) ?? []).map(([label, value]) => [label, text(value)]),
    ['Asset', text(item.assetId)],
    ['Asset type', text(item.assetType)],
    ['System class', text(item.systemClass)],
    ['Segment', text(item.segmentName)],
    ['Description', text(item.description)],
    ['Location', place],
    ['FL511 event', item.related?.eventId],
    ['Source', item.sourceLabel],
  ];
}

/** What a search in the explorer matches against — the record's own words, nothing derived. */
export function maintenanceSearchText(asset) {
  const item = asset?.source;
  if (!item) return asset?.id ?? '';
  return [item.id, item.title, item.status, item.priority, item.assetId, item.assetType, item.segmentName, item.description]
    .filter(Boolean).join(' ').toLowerCase();
}

/**
 * The filters a set of maintenance records actually supports. Offered only where the records have
 * the field: a class with no priority gets no priority filter.
 */
/**
 * One filter per distinct value a record carries, built from the data rather than listed here.
 *
 * These carry a `group`, which tells the explorer to offer them as a dropdown instead of chips: a
 * class like the incidents has fifteen types, and fifteen chips would push the cards off the screen.
 * Ordered by how many records each value has, so the common ones are reachable first.
 *
 * The list of values and the COUNTS beside them come from different sets on purpose. The values come
 * from the whole class, so the taxonomy does not rearrange itself underneath the cursor as a date
 * range moves. The counts come from `counted` — everything the other filters already leave on screen
 * — so each number is exactly how many records choosing that value would show, and a type with none
 * in the current range reads "(0)" rather than promising records that are not there.
 *
 * @param {object[]} assets every record of the class: what values exist
 * @param {{group: string, prefix: string, read: (item: object) => string|null, counted?: object[]}} spec
 */
export function valueFilters(assets, { group, prefix, read, counted = assets }) {
  const values = new Set();
  for (const asset of assets) {
    const value = text(read(asset.source ?? {}));
    if (value) values.add(value);
  }
  const counts = new Map();
  for (const asset of counted) {
    const value = text(read(asset.source ?? {}));
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...values]
    .map(value => [value, counts.get(value) ?? 0])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([value, count]) => ({
      id: `${prefix}:${value.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      label: value, group, count,
      match: asset => text(read(asset.source ?? {})) === value,
    }));
}

/**
 * The three inspection forms the register carries.
 *
 * The family is already each record's title; this makes it something to narrow by. The corridor's
 * inspections are mostly ITS (1,046 of 1,582), so looking at the roadway safety ones meant reading
 * past two thirds of the list. The names are the register's own — "ITS Asset Inspection V3" — rather
 * than tidied-up labels, so what is picked here matches what the card underneath says.
 */
export const inspectionFamilyFilters = (assets, counted) =>
  valueFilters(assets, {
    group: 'Inspection form', prefix: 'inspection-family', counted,
    read: item => field(item.raw ?? item, 'inspection_form_family'),
  });

/** The crash taxonomy the incident class carries — "Multi-vehicle crash", "Rear-end crash", … */
export const incidentTypeFilters = (assets, counted) =>
  valueFilters(assets, { group: 'Incident type', prefix: 'incident-type', read: item => item.title, counted });

export function maintenanceFilters(assets) {
  const items = assets.map(asset => asset.source).filter(Boolean);
  const has = predicate => items.some(predicate);
  const isOpen = item => item.status && !/closed|completed|resolved|cleared/i.test(item.status);
  return [
    // Live is provenance, not a separate work state. A live record belongs in All and in every
    // operational filter it actually satisfies (Open, High priority, Failed, and so on).
    ...(has(isOpen) ? [{ id: 'open', label: 'Open', match: asset => isOpen(asset.source ?? {}) }] : []),
    ...(has(item => item.priority === 'High') ? [{ id: 'high', label: 'High priority', match: asset => asset.source?.priority === 'High' }] : []),
    ...(has(item => /fail/i.test(item.status ?? '')) ? [{ id: 'failed', label: 'Failed', match: asset => /fail/i.test(asset.source?.status ?? '') }] : []),
    ...(has(item => !Number.isFinite(item.latitude)) ? [{ id: 'unplaced', label: 'No location', match: asset => !asset.coordinates }] : []),
  ];
}

/**
 * A record's date, however its class spells it. The time of day is always midnight, so it is dropped.
 *
 * Two spellings are in play: the committed export writes ISO ("2024-04-16T00:00:00"), the live
 * classes write day-first ("17/11/2024"). `new Date` reads a slashed date as US month-FIRST, which
 * turns 4 November into 11 April without complaining — wrong for every value whose day happens to
 * be 12 or less. Day-first is therefore parsed explicitly rather than left to the engine. (Verified
 * against the instance: of 1,554 work-order dates, 936 have a first component above 12 and none
 * has a second above 12.)
 */
export function maintenanceDate(value) {
  const string = text(value);
  if (!string) return null;
  const parts = maintenanceDateParts(string);
  if (parts) {
    return new Date(Date.UTC(parts.year, parts.month - 1, parts.day))
      .toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  const date = new Date(string);
  return Number.isNaN(date.getTime()) ? string
    : date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * The calendar components of a record's date, whichever of the two spellings it uses.
 *
 * @returns {{year: number, month: number, day: number}|null} null when the value is not one of the
 *   two known shapes, or when its components are not a real date — which is left as written by the
 *   caller rather than reinterpreted.
 */
export function maintenanceDateParts(value) {
  const string = text(value);
  if (!string) return null;
  // A trailing time is allowed and ignored, exactly as it is for ISO below: the register writes
  // both "17/11/2024" and "30/03/2026 00:00", and anchoring on the year alone silently dropped
  // every value of the second kind — 107 of the 182 crash records read as having no date at all.
  const dayFirst = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[T ]|$)/.exec(string);
  // An ISO value here carries no timezone ("2024-04-16T00:00:00"), so `new Date` reads it as LOCAL
  // midnight and formatting it in UTC moves it a day west of Greenwich. These are calendar dates,
  // not instants, so the components are taken as written in both formats.
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/.exec(string);
  if (!dayFirst && !iso) return null;
  const [year, month, day] = dayFirst
    ? [Number(dayFirst[3]), Number(dayFirst[2]), Number(dayFirst[1])]
    : [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

const pad = value => String(value).padStart(2, '0');

/**
 * A record's date as a sortable, comparable calendar key: "2024-05-27".
 *
 * This is what the date-range filter compares against, and it is deliberately a calendar key rather
 * than a timestamp — the classes record the DAY something was reported, and turning that into an
 * instant would make a record's membership of a range depend on the reader's timezone.
 *
 * @returns {string|null} null when the record carries no date the two known formats can be read as,
 *   which is why a date range excludes it: "when" is unknown, not "outside the range".
 */
export function maintenanceDateKey(value) {
  const parts = maintenanceDateParts(value);
  if (parts) return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
  const string = text(value);
  if (!string) return null;
  const date = new Date(string);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** How much of a class's history a workspace opens on. */
export const DEFAULT_WINDOW_MONTHS = 6;

/** A Date's calendar key in the reader's own timezone — "today" is a local idea, not a UTC one. */
export const todayKey = (today = new Date()) =>
  `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

/**
 * The window a class opens on: this calendar month and the five before it, ending today.
 *
 * Measured from the clock, not from the records. The end bound is today rather than the end of the
 * month, so a record dated later than now — which these classes do carry — is not shown as if it had
 * already happened. Widening the range is an explicit act; the default never volunteers the future.
 *
 * @param {{months?: number, today?: Date}} [options]
 * @returns {{from: string, to: string}} inclusive calendar keys
 */
export function currentDateWindow({ months = DEFAULT_WINDOW_MONTHS, today = new Date() } = {}) {
  // Whole calendar months: six months ending in September starts on 1 April, not on the 28th of it.
  const first = new Date(today.getFullYear(), today.getMonth() - (months - 1), 1);
  return { from: `${first.getFullYear()}-${pad(first.getMonth() + 1)}-01`, to: todayKey(today) };
}

/**
 * The scenario state beside the baseline.
 *
 * "NORMAL" alone would read as the asset's condition; while a scenario is running this says which
 * scenario put it in that state, so the two can never be confused for one another.
 */
const simulationLabel = state => {
  const status = text(state?.status) ?? 'NORMAL';
  if (status === 'NORMAL' || !state?.scenarioId) return status;
  const mode = text(state?.failureType);
  return `${status}${mode ? ` (${mode.toLowerCase().replace(/_/g, ' ')})` : ''} · ${state.scenarioId}`;
};

/** How a piece of gantry equipment was identified, in words an operator can act on. */
const identificationLabel = identification => (
  identification === 'NAMED' ? 'Named in the 3D model'
    : identification === 'GROUP_UNKNOWN' ? 'Type named; equipment group not stated'
      : 'Not identified in the 3D model');

/** One entry per maintenance class; everything else about them is identical. */
const MAINTENANCE_TYPE = ({ id, label, singular, title = singular, icon, statusTone, extraFilters = null,
  /** What "reported" means for this class — the column its own sheet opens a record with. */
  dateLabel = 'Reported' }) => Object.freeze({
  id, label, singular, detailsTitle: `${title} Details`, icon,
  dateLabel,
  // Every maintenance class records the day a record was opened, so all of them can be browsed by
  // date. `getDateKey` is what the range filter compares; `getCardDate` is what the card prints.
  getDateKey: asset => maintenanceDateKey(asset.source?.createdDate),
  getCardDate: asset => maintenanceDate(asset.source?.createdDate),
  // Not a map layer: the Maintenance workspace decides what is loaded and drawn.
  layerId: null,
  emptyMessage: `No ${label.toLowerCase()} found.`,
  errorMessage: `Unable to load ${label.toLowerCase()} from DataConnect.`,
  getTitle: asset => asset.id,
  getSubtitle: asset => [text(asset.source?.assetType), text(asset.source?.title)].filter(Boolean).join(' · ') || null,
  getCardStatus: asset => liveTone(statusTone(asset.source ?? {}), asset.source),
  getStatus: () => null,
  details: asset => maintenanceDetails(asset.source),
  getSearchText: maintenanceSearchText,
  // `counted` is what the other filters leave on screen; the chips themselves are offered on the
  // whole class, so a date range narrows the numbers without making controls come and go.
  getFilters: (assets, counted = assets) => [...maintenanceFilters(assets), ...(extraFilters?.(assets, counted) ?? [])],
});

/** Live DataConnect records lead their card status with LIVE; historical ones are unchanged. */
const liveTone = (tone, item) => (item?.live
  ? { label: ['LIVE', tone?.label ?? text(item.status)].filter(Boolean).join(' · '), tone: tone?.tone ?? 'warn' } : tone);

const workTone = item => {
  const status = text(item.status);
  if (!status) return null;
  const tone = /awaiting|pending|assigned/i.test(status) ? 'warn' : /closed|completed/i.test(status) ? 'ok' : 'muted';
  return { label: item.priority === 'High' ? `${status} · High priority` : status, tone };
};

export const ASSET_TYPES = Object.freeze({
  workOrder: MAINTENANCE_TYPE({ id: 'workOrder', label: 'Work Orders', singular: 'Work order', title: 'Work Order', icon: 'workOrder', statusTone: workTone, dateLabel: 'Opened' }),
  ticket: MAINTENANCE_TYPE({ id: 'ticket', label: 'Tickets', singular: 'Ticket', icon: 'ticket', statusTone: workTone, dateLabel: 'Opened' }),
  task: MAINTENANCE_TYPE({ id: 'task', label: 'Tasks', singular: 'Task', icon: 'task', statusTone: workTone, dateLabel: 'Scheduled' }),
  incidentRecord: MAINTENANCE_TYPE({
    id: 'incidentRecord', label: 'Incidents', singular: 'Incident', icon: 'incidentRecord', dateLabel: 'Reported',
    // 178 crash records across fifteen types: the type is the first thing an operator narrows by.
    extraFilters: incidentTypeFilters,
    // An incident has no status; what matters is whether it closed lanes or hurt anyone.
    statusTone: item => {
      const harm = /^y/i.test(item.related?.injuries ?? '') || Number(item.related?.fatalities) > 0;
      const closure = /^y/i.test(item.related?.laneClosure ?? '');
      return harm ? { label: 'Injuries reported', tone: 'warn' } : closure ? { label: 'Lane closure', tone: 'warn' } : null;
    },
  }),
  inspection: MAINTENANCE_TYPE({
    id: 'inspection', label: 'Inspections', singular: 'Inspection', icon: 'inspection', dateLabel: 'Inspected',
    // ITS, Roadway Safety and Post-Incident are three different forms in one list; the family is
    // the first thing an inspector narrows by.
    extraFilters: inspectionFamilyFilters,
    statusTone: item => {
      const status = text(item.status);
      if (!status) return null;
      const failed = /fail/i.test(status);
      return { label: item.priority ? `${status} · risk ${item.priority}` : status, tone: failed ? 'warn' : 'ok' };
    },
  }),
  damagedAsset: MAINTENANCE_TYPE({
    id: 'damagedAsset', label: 'Damaged Assets', singular: 'Damaged asset', title: 'Damaged Asset', icon: 'damagedAsset', dateLabel: 'Reported',
    statusTone: item => ({ label: text(item.status) ?? 'Damaged', tone: 'warn' }),
  }),
  lighting: Object.freeze({
    id: 'lighting', label: 'Lighting', singular: 'Lighting asset', detailsTitle: 'Lighting Asset Details', icon: 'lighting', layerId: 'lighting',
    emptyMessage: 'No lighting assets in the selected categories.', errorMessage: 'Unable to load lighting. Use Retry lighting in All layers.',
    // The ID is the title because it is what the map marker shows; the two must read the same.
    getTitle: asset => asset.id,
    // DataConnect's own `Asset Category`, verbatim.
    getSubtitle: asset => text(asset.source?.record?.['Asset Category']),
    // The record's Segment column, labelled for what it holds in this record (see lightingPlace).
    getCardStatus: asset => {
      const place = lightingPlace(asset.source?.record);
      return place ? { label: place.card, tone: 'muted' } : null;
    },
    getStatus: () => null,
    details: asset => lightingDetails(asset.source?.record ?? {}, asset),
  }),
  messageSign: Object.freeze({
    id: 'messageSign', label: 'Message Signs', singular: 'Message Sign', icon: 'messageSign',
    layerId: 'message-signs', legacyDetailsPanel: true,
    emptyMessage: 'No message signs are reported along the corridor.',
    errorMessage: 'Unable to load FL511 message signs. Use Retry message signs in All layers.',
    getTitle: asset => asset.name,
    getSubtitle: asset => positionLabel(asset),
    getStatus: () => null,
    details: asset => [['Sign ID', asset.id], ['Location', asset.source?.title]],
  }),
  gantry: Object.freeze({
    id: 'gantry',
    // The card omits status: every gantry reads "Placed", which distinguishes nothing. The
    // details panel still reports it.
    getCardStatus: () => null,
    label: 'Toll Gantries',
    singular: 'Gantry',
    detailsTitle: 'Toll Gantry Details',
    icon: 'gantry',
    /** The Map Explorer layer that turns this dataset on. */
    layerId: 'gantries',
    emptyMessage: 'No toll gantries are available in the current dataset.',
    errorMessage: 'Unable to load toll gantries.',
    getTitle: asset => asset.name,
    getSubtitle: asset => positionLabel(asset) ?? text(asset.source?.layerLabel),
    getStatus: asset => (asset.source?.enabled === false ? { label: 'Disabled', tone: 'muted' } : { label: 'Placed', tone: 'ok' }),
    /**
     * Rows for the details panel. Only what the record actually carries — a gantry record has a
     * measured heading and a placement, and no operational status, so none is claimed.
     */
    details: asset => [
      ['Gantry', text(asset.name)],
      ['Corridor position', asset.corridorMiles == null ? null : `${asset.corridorMiles.toFixed(2)} mi along corridor`],
      ['Latitude', asset.coordinates ? asset.coordinates.latitude.toFixed(6) : null],
      ['Longitude', asset.coordinates ? asset.coordinates.longitude.toFixed(6) : null],
      ['Heading', number(asset.source?.heading) == null ? null : `${Number(asset.source.heading).toFixed(1)}°`],
      ['Model', text(asset.source?.modelKey)],
      ['Layer', text(asset.source?.layerLabel)],
    ],
  }),

  /**
   * An OpenStreetMap toll gantry.
   *
   * Separate from `gantry` on purpose. That type is the placed 3D models — where a structure was
   * put in the scene. This one is the published tolling record: who operates the gantry, what it
   * charges and what it accepts. The two describe the same structures but answer different
   * questions, and merging them would mean a model's placement standing in for a toll attribute.
   */
  tollGantry: Object.freeze({
    id: 'tollGantry', label: 'Toll Gantries', singular: 'Toll gantry', detailsTitle: 'Toll Gantry',
    icon: 'gantry',
    emptyMessage: 'No toll gantries are published for this corridor.',
    errorMessage: 'Unable to load toll gantries.',
    getTitle: asset => asset.name,
    getSubtitle: asset => text(asset.source?.operator) ?? positionLabel(asset),
    // The charge is the record's own tag. A gantry that does not publish one says so.
    getCardStatus: asset => (asset.source?.sunpassCharge
      ? { label: `SunPass ${asset.source.sunpassCharge}`, tone: 'ok' }
      : { label: 'No charge published', tone: 'muted' }),
    getStatus: () => null,
    details: asset => [
      ['Operator', text(asset.source?.operator)],
      ['SunPass charge', text(asset.source?.sunpassCharge)],
      ['Accepted', asset.source?.payments?.length ? asset.source.payments.join(', ') : null],
      ['Corridor position', asset.corridorMiles == null ? null : `${asset.corridorMiles.toFixed(2)} mi along corridor`],
      ['Latitude', asset.coordinates ? asset.coordinates.latitude.toFixed(6) : null],
      ['Longitude', asset.coordinates ? asset.coordinates.longitude.toFixed(6) : null],
      ['OSM node', text(asset.id)],
      // Named only where a model actually stands there, with the measured distance that says so.
      ['3D model', asset.source?.modelId
        ? `${asset.source.modelName ?? asset.source.modelId} · ${asset.source.modelDistanceM} m away`
        : null],
      ['Source', text(asset.source?.attribution)],
    ],
  }),

  /**
   * One piece of equipment on a toll gantry, as the 3D model names it.
   *
   * Everything here comes from the GLB: the model is the only source that says this gantry carries
   * an RFID antenna on the near side of its second equipment group. Nothing operational is
   * connected to these assets yet, and every row that would need such a feed says so rather than
   * showing a plausible value.
   */
  gantryEquipment: Object.freeze({
    id: 'gantryEquipment', label: 'Gantry Equipment', singular: 'Equipment',
    detailsTitle: 'Gantry Equipment', icon: 'gantry',
    // Every part of this class stands on one structure. A corridor mini-map of it is 15 miles of
    // road with sixty-one dots in the same pixel, so this class does without one.
    hideMiniMap: true,
    // Selecting a piece of equipment is how a what-if starts, so the action is offered here rather
    // than requiring the operator to find a card and select the same asset again.
    primaryAction: Object.freeze({ id: 'simulateFailure', label: 'Simulate failure' }),
    emptyMessage: 'No equipment is modelled on this gantry.',
    errorMessage: 'Unable to read the gantry equipment manifest.',
    getTitle: asset => asset.name,
    getSubtitle: asset => asset.id,
    // The synthetic baseline, in its own colour. A part the overlay does not cover says so rather
    // than borrowing a status from one that is covered.
    getCardStatus: asset => {
      const status = statusPresentation(asset.source?.operationalStatus);
      return status ? { label: status.label, tone: status.tone } : { label: NOT_CONNECTED, tone: 'muted' };
    },
    getStatus: () => null,
    /**
     * The block above the rows: the baseline condition, its health, and the standing reminder that
     * all of it is demonstration data rather than anything this gantry reported.
     */
    detailsBanner: asset => {
      const status = statusPresentation(asset.source?.operationalStatus);
      const health = Number(asset.source?.health?.score);
      return {
        status: status ? { label: status.label, tone: status.tone } : { label: NOT_CONNECTED, tone: 'muted' },
        meter: Number.isFinite(health) && healthLabel(asset.source?.health)
          ? { value: health, label: healthLabel(asset.source.health), tone: status?.tone ?? 'muted' }
          : null,
        note: asset.source?.dataOrigin === 'SYNTHETIC_DEMO'
          ? { label: SYNTHETIC_LABEL, tooltip: syntheticProvenance.explanation ?? SYNTHETIC_EXPLANATION }
          : null,
      };
    },
    getSearchText: asset => `${asset.id} ${asset.name} ${asset.source?.nodeName ?? ''}`.toLowerCase(),
    /** Type, equipment group and side — the three ways an inventory of a gantry is read. */
    getFilters: (assets, counted = assets) => [
      ...valueFilters(assets, { group: 'Equipment type', prefix: 'equip-type', counted,
        read: source => EQUIPMENT_TYPES[source?.type]?.label ?? null }),
      ...valueFilters(assets, { group: 'Lane group', prefix: 'equip-lane', counted,
        read: source => (source?.laneGroup == null ? null : `Lane ${source.laneGroup}`) }),
      ...valueFilters(assets, { group: 'Side', prefix: 'equip-side', counted,
        read: source => (source?.side ? sideLabel(source.side) : null) }),
      // The baseline condition as a filter: "show me what is failed" is the first thing asked of
      // an inventory. It narrows the list, never the model — all 61 parts stay drawn and pickable.
      ...valueFilters(assets, { group: 'Status', prefix: 'equip-status', counted,
        read: source => statusPresentation(source?.operationalStatus)?.label ?? null }),
    ],
    details: asset => [
      ['Asset ID', text(asset.id)],
      ['Asset type', EQUIPMENT_TYPES[asset.source?.type]?.singular ?? null],
      ['Gantry', text(asset.source?.gantryId)],
      // Named "provisional" wherever it appears: the modeller's grouping is not a surveyed lane.
      ['Lane group', asset.source?.laneGroup == null ? 'Not identified' : `${asset.source.laneGroup} (provisional)`],
      ['Side', asset.source?.side ? sideLabel(asset.source.side) : NOT_AVAILABLE],
      ['Function', text(asset.source?.equipmentFunction) ?? NOT_AVAILABLE],
      ['GLB node', text(asset.source?.nodeName)],
      ['Identification', identificationLabel(asset.source?.identification)],
      // Below here is the synthetic overlay. Each row falls back to the honest "nothing is
      // connected" wording, so a part the overlay does not cover never borrows a neighbour's data.
      ['Operational status', statusPresentation(asset.source?.operationalStatus)?.label ?? NOT_CONNECTED],
      ['Health', healthLabel(asset.source?.health) ?? NOT_CONNECTED],
      ['Manufacturer', text(asset.source?.manufacturer) ?? NOT_AVAILABLE],
      ['Model number', text(asset.source?.modelNumber) ?? NOT_AVAILABLE],
      ['Serial number', text(asset.source?.serialNumber) ?? NOT_AVAILABLE],
      ['Last inspection', formatDate(asset.source?.lastInspection) ?? NOT_AVAILABLE],
      ['Last maintenance', formatDate(asset.source?.lastMaintenance) ?? NOT_AVAILABLE],
      // Reliability figures are the demo baseline a scenario will reason from, not a measurement.
      ['Annual failure risk', asset.source?.baselineReliability?.annualFailureProbability == null ? null
        : `${(asset.source.baselineReliability.annualFailureProbability * 100).toFixed(1)}% (modelled)`],
      ['Repair estimate', asset.source?.baselineReliability?.estimatedRepairHours == null ? null
        : `${asset.source.baselineReliability.estimatedRepairHours} h (modelled)`],
      // Still genuinely unconnected: no work-order system is wired to these parts.
      ['Related work orders', NOT_CONNECTED],
      // The scenario state, kept apart from the baseline above: a what-if marking this FAILED does
      // not change what the baseline says the part's condition is. Both are shown, side by side,
      // so an operator reading the panel during a scenario can see which is which.
      ['Simulation state', simulationLabel(asset.source?.simulationState)],
      ['Data source', asset.source?.dataOrigin === 'SYNTHETIC_DEMO' ? SYNTHETIC_LABEL : null],
    ],
  }),

  /** A 595 Express access node or ORT mainline gantry, from the corridor's own extract. */
  expressGantry: Object.freeze({
    id: 'expressGantry', label: 'Express Gantries', singular: 'Express gantry',
    detailsTitle: 'Express Gantry', icon: 'gantry',
    emptyMessage: 'No express gantries are published for this corridor.',
    errorMessage: 'Unable to load express gantries.',
    getTitle: asset => asset.name,
    getSubtitle: asset => (asset.source?.milepost == null ? positionLabel(asset)
      : `${asset.id} · MP ${Number(asset.source.milepost).toFixed(1)}`),
    // Open or closed is the operational fact on these; a record without one claims neither.
    getStatus: asset => (text(asset.source?.status)
      ? { label: String(asset.source.status).toUpperCase(), tone: /open/i.test(asset.source.status) ? 'ok' : 'warn' }
      : null),
    details: asset => [
      ['Gantry', text(asset.id)],
      ['Type', asset.source?.gantryType === 'access_node' ? 'Express access node'
        : asset.source?.gantryType === 'ort_mainline' ? 'Open road tolling — mainline' : null],
      ['Milepost', asset.source?.milepost == null ? null : `MP ${Number(asset.source.milepost).toFixed(1)}`],
      ['Direction', text(asset.source?.direction)],
      ['Lanes', asset.source?.laneCount == null ? null : String(asset.source.laneCount)],
      ['Status', text(asset.source?.status)],
      ['DMS message', text(asset.source?.dmsText)],
      ['Source', text(asset.source?.attribution)],
    ],
  }),

  camera: Object.freeze({
    id: 'camera',
    label: 'Traffic Cameras',
    singular: 'Camera',
    detailsTitle: 'CCTV Camera Details',
    icon: 'camera',
    layerId: 'cameras',
    // Cameras keep their existing details panel. It carries the live snapshot image and the Street
    // View action, which are real capabilities rather than a different rendering of the same
    // fields — replacing it with a generic field list would be a downgrade dressed as consistency.
    // Selection still flows through the one shared mechanism; only the panel differs.
    legacyDetailsPanel: true,
    emptyMessage: 'No traffic cameras are available in the current dataset.',
    errorMessage: 'Unable to load traffic cameras.',
    getTitle: asset => asset.name,
    // The camera dataset has no milepost field — only a prose description like "I-595 ~MP 8.5".
    // Shown verbatim, approximation and all, rather than parsed into a number it does not claim.
    getSubtitle: asset => text(asset.source?.description) ?? positionLabel(asset),
    // The dataset's `video_enabled` flag does not reflect what the corridor actually serves — the
    // feeds it marks as available are not playable — so no operational status is claimed on the
    // card. An unverified "Video available" is worse than saying nothing, because an operator
    // would act on it. The raw flag stays visible in the details panel as source data.
    getStatus: () => null,
    details: asset => [
      ['Camera ID', text(asset.source?.camera_id)],
      ['Description', text(asset.source?.description)],
      ['Direction', text(asset.source?.direction)],
      ['Distance to I-595', number(asset.source?.distance_to_i595_network_m) == null
        ? null : `${Number(asset.source.distance_to_i595_network_m).toFixed(1)} m`],
      ['Express camera', asset.source?.is_express_camera === true ? 'Yes' : null],
      // Reported as the dataset's own field, not as a promise that a feed will play.
      ['Video flag (source data)', asset.source?.video_enabled === true ? 'Enabled' : null],
      ['Latitude', asset.coordinates ? asset.coordinates.latitude.toFixed(6) : null],
      ['Longitude', asset.coordinates ? asset.coordinates.longitude.toFixed(6) : null],
    ],
  }),

  bridge: Object.freeze({
    id: 'bridge',
    label: 'Bridges',
    singular: 'Bridge',
    detailsTitle: 'Bridge Details',
    icon: 'bridge',
    layerId: 'structures',
    emptyMessage: 'No bridges are available in the current dataset.',
    errorMessage: 'Unable to load bridges.',
    getTitle: asset => asset.name,
    getSubtitle: asset => positionLabel(asset),
    getStatus: asset => {
      const side = text(asset.source?.road_side);
      return side ? { label: `Road side ${side}`, tone: 'muted' } : null;
    },
    details: asset => [
      ['Bridge', text(asset.name)],
      ['Structure ID', text(asset.source?.structureId ?? asset.source?.structure_id)],
      ['Begin post', number(asset.source?.begin_post) == null ? null : Number(asset.source.begin_post).toFixed(3)],
      ['End post', number(asset.source?.end_post) == null ? null : Number(asset.source.end_post).toFixed(3)],
      ['Road side', text(asset.source?.road_side)],
      ['Roadway', text(asset.source?.roadway)],
      ['Length', number(asset.source?.shape_length_m) == null
        ? null : `${Number(asset.source.shape_length_m).toFixed(1)} m`],
      ['County', text(asset.source?.county)],
      ['Source', text(asset.source?.source)],
    ],
  }),

  laneBarrier: Object.freeze({
    id: 'laneBarrier',
    // Same as gantries: "Placed" on every card carries no information.
    getCardStatus: () => null,
    label: 'Lane Barriers',
    singular: 'Barrier',
    detailsTitle: 'Lane Barrier Details',
    icon: 'gantry',
    layerId: 'lane-barriers',
    emptyMessage: 'No lane barriers are available in the current dataset.',
    errorMessage: 'Unable to load lane barriers.',
    getTitle: asset => asset.name,
    getSubtitle: asset => positionLabel(asset) ?? text(asset.source?.layerLabel),
    getStatus: asset => (asset.source?.enabled === false ? { label: 'Disabled', tone: 'muted' } : { label: 'Placed', tone: 'ok' }),
    details: asset => [
      ['Barrier', text(asset.name)],
      ['Corridor position', asset.corridorMiles == null ? null : `${asset.corridorMiles.toFixed(2)} mi along corridor`],
      ['Latitude', asset.coordinates ? asset.coordinates.latitude.toFixed(6) : null],
      ['Longitude', asset.coordinates ? asset.coordinates.longitude.toFixed(6) : null],
      ['Heading', number(asset.source?.heading) == null ? null : `${Number(asset.source.heading).toFixed(1)}°`],
      ['Model', text(asset.source?.modelKey)],
    ],
  }),

  signal: Object.freeze({
    id: 'signal',
    label: 'Traffic Signals',
    singular: 'Signal',
    icon: 'signal',
    layerId: 'signals',
    // Keeps its own panel: it already presents these records, and replacing it would gain nothing.
    legacyDetailsPanel: true,
    emptyMessage: 'No traffic signals are available in the current dataset.',
    errorMessage: 'Unable to load traffic signals.',
    getTitle: asset => asset.name,
    // The title already names the cross street, so the subtitle carries position instead of
    // repeating it back.
    getSubtitle: asset => positionLabel(asset) ?? text(asset.source?.signal_type),
    getStatus: asset => {
      const status = text(asset.source?.section_status);
      return status ? { label: status, tone: 'muted' } : null;
    },
    details: asset => [
      ['Signal ID', text(asset.source?.signal_id)],
      ['Cross street', text(asset.source?.cross_street)],
      ['Type', text(asset.source?.signal_type)],
    ],
  }),

  incident: Object.freeze({
    id: 'incident',
    label: 'Incidents',
    singular: 'Incident',
    icon: 'incident',
    layerId: 'incidents',
    emptyMessage: 'No incidents are reported on the corridor right now.',
    errorMessage: 'Unable to load incidents.',
    getTitle: asset => asset.name,
    // Live Ops resolves the carriageway and section; that is what an operator scans a card for.
    // Without it (an event the classifier could not place) the corridor position is still shown.
    getSubtitle: asset => liveOpsPlace(asset) ?? text(asset.source?.roadway) ?? positionLabel(asset),
    getStatus: asset => {
      const severity = text(asset.source?.severity);
      return severity ? { label: severity, tone: 'warn' } : null;
    },
    details: asset => [
      ['Roadway', text(asset.source?.roadway)],
      ['Severity', text(asset.source?.severity)],
      ['Status', text(asset.source?.status)],
    ],
  }),

  construction: Object.freeze({
    id: 'construction',
    label: 'Construction',
    singular: 'Work zone',
    icon: 'construction',
    layerId: 'construction',
    emptyMessage: 'No construction is reported on the corridor right now.',
    errorMessage: 'Unable to load construction.',
    getTitle: asset => asset.name,
    // Live Ops resolves the carriageway and section; that is what an operator scans a card for.
    // Without it (an event the classifier could not place) the corridor position is still shown.
    getSubtitle: asset => text(asset.source?.roadway) ?? positionLabel(asset),
    getStatus: asset => {
      const status = text(asset.source?.status);
      return status ? { label: status, tone: 'warn' } : null;
    },
    details: asset => [
      ['Roadway', text(asset.source?.roadway)],
      ['Direction', text(asset.source?.direction)],
      ['Status', text(asset.source?.status)],
    ],
  }),
  congestion: Object.freeze({
    id: 'congestion',
    label: 'Congestion',
    singular: 'Queue',
    icon: 'congestion',
    layerId: 'congestion',
    emptyMessage: 'No congestion is reported on the corridor right now.',
    errorMessage: 'Unable to load congestion.',
    getTitle: asset => asset.name,
    // Live Ops resolves the carriageway and section; that is what an operator scans a card for.
    // Without it (an event the classifier could not place) the corridor position is still shown.
    getSubtitle: asset => text(asset.source?.roadway) ?? positionLabel(asset),
    getStatus: asset => {
      const status = text(asset.source?.status);
      return status ? { label: status, tone: 'warn' } : null;
    },
    details: asset => [
      ['Roadway', text(asset.source?.roadway)],
      ['Direction', text(asset.source?.direction)],
      ['Status', text(asset.source?.status)],
    ],
  }),
  disabledVehicle: Object.freeze({
    id: 'disabledVehicle',
    label: 'Disabled Vehicles',
    singular: 'Disabled vehicle',
    icon: 'disabledVehicle',
    layerId: 'disabled-vehicles',
    emptyMessage: 'No disabled vehicles are reported on the corridor right now.',
    errorMessage: 'Unable to load disabled vehicles.',
    getTitle: asset => asset.name,
    // Live Ops resolves the carriageway and section; that is what an operator scans a card for.
    // Without it (an event the classifier could not place) the corridor position is still shown.
    getSubtitle: asset => text(asset.source?.roadway) ?? positionLabel(asset),
    getStatus: asset => {
      const status = text(asset.source?.status);
      return status ? { label: status, tone: 'warn' } : null;
    },
    details: asset => [
      ['Roadway', text(asset.source?.roadway)],
      ['Direction', text(asset.source?.direction)],
      ['Status', text(asset.source?.status)],
    ],
  }),



  closure: Object.freeze({
    id: 'closure',
    label: 'Closures',
    singular: 'Closure',
    icon: 'closure',
    layerId: 'closures',
    emptyMessage: 'No closures are reported on the corridor right now.',
    errorMessage: 'Unable to load closures.',
    getTitle: asset => asset.name,
    // Live Ops resolves the carriageway and section; that is what an operator scans a card for.
    // Without it (an event the classifier could not place) the corridor position is still shown.
    getSubtitle: asset => text(asset.source?.roadway) ?? positionLabel(asset),
    getStatus: asset => {
      const status = text(asset.source?.status);
      return status ? { label: status, tone: 'warn' } : null;
    },
    details: asset => [
      ['Roadway', text(asset.source?.roadway)],
      ['Direction', text(asset.source?.direction)],
      ['Status', text(asset.source?.status)],
    ],
  }),

  /**
   * Everything that has CLEARED inside Live Ops' selected history window.
   *
   * One type rather than five, because "what has finished" is browsed as a single list: an operator
   * reviewing the last six hours does not care whether it was a queue or a closure until they filter
   * for it, which the Event type dropdown below does. It is the only type that mixes all five event
   * kinds, so its card carries which kind each one was.
   *
   * It has no layerId: cleared events have no layer of their own. Live Ops swaps the whole live-event
   * layer into cleared mode while this type is open (liveEvents.setClearedOnly), so there is nothing
   * here for the explorer to switch on.
   */
  clearedEvent: Object.freeze({
    id: 'clearedEvent',
    label: 'Cleared Events',
    singular: 'Cleared event',
    detailsTitle: 'Cleared Event Details',
    icon: 'cleared',
    layerId: null,
    emptyMessage: 'Nothing has cleared in the selected history window.',
    errorMessage: 'Unable to load cleared events.',
    // Browsable by the day it cleared, which is the only date one of these has. `getDateKey` is what
    // the range filter compares; both are corridor days, so the filter agrees with the card.
    dateLabel: 'Cleared',
    getDateKey: asset => clearedDateKey(asset.source),
    getCardDate: asset => clearedAtLabel(asset.source),
    getTitle: asset => asset.name,
    // What kind it was and where, since the list mixes all five kinds together.
    getSubtitle: asset => [LIVE_EVENT_LABELS[asset.source?.type], liveOpsPlace(asset) ?? text(asset.source?.roadway) ?? positionLabel(asset)]
      .filter(Boolean).join(' · '),
    // Severity, not the cleared time: getCardDate already prints when it cleared, and a card that
    // says "Sep 28" twice in two different truncations is noise where the severity should be.
    getStatus: asset => {
      const severity = text(asset.source?.severity);
      return severity ? { label: severity, tone: 'warn' } : null;
    },
    /** The Event type dropdown: the five kinds, each counted, in the strip's own filter row. */
    getFilters: (assets, counted = assets) =>
      valueFilters(assets, {
        group: 'Event type', prefix: 'cleared-type', counted,
        read: source => LIVE_EVENT_LABELS[source?.type] ?? null,
      }),
    details: asset => [
      ['Event type', LIVE_EVENT_LABELS[asset.source?.type] ?? null],
      ['Cleared', clearedAtLabel(asset.source)],
      ['Severity', text(asset.source?.severity)],
      ['Roadway', text(asset.source?.roadway)],
      ['Direction', text(asset.source?.direction)],
    ],
  }),

  /**
   * An asset the maintenance record shows to be at safety risk.
   *
   * Not a DataConnect class: the registry carries no criticality (empty on all 5,015 rows), so this
   * type is derived from what has happened to each asset — a failed inspection, an open
   * high-priority work order, or live damage. Its card, its markers and this list all count the
   * same set, and every one of them can be traced back to a record.
   */
  riskAsset: Object.freeze({
    id: 'riskAsset',
    label: 'Assets at Risk',
    singular: 'Asset',
    detailsTitle: 'Asset Risk',
    icon: 'assetRisk',
    layerId: null,
    emptyMessage: 'No asset has a failed inspection, an open high-priority work order or live damage.',
    errorMessage: 'Unable to work out which assets are at risk.',
    dateLabel: 'Last evidence',
    getDateKey: asset => maintenanceDateKey(asset.source?.createdDate),
    getCardDate: asset => maintenanceDate(asset.source?.createdDate),
    getTitle: asset => asset.name,
    getSubtitle: asset => [asset.source?.category, asset.source?.segment].filter(Boolean).join(' · ') || positionLabel(asset),
    getStatus: asset => {
      const priority = text(asset.source?.priority);
      return priority ? { label: priority, tone: /high/i.test(priority) ? 'warn' : 'muted' } : null;
    },
    /** Why each asset is listed, so the set can be narrowed to one kind of evidence. */
    getFilters: (assets, counted = assets) => {
      const of = (id, label, has) => {
        const count = counted.filter(asset => has(asset.source ?? {})).length;
        return counted.length && assets.some(asset => has(asset.source ?? {}))
          ? [{ id, label, group: 'Evidence', count, match: asset => has(asset.source ?? {}) }] : [];
      };
      return [
        ...of('risk-damaged', 'Damaged (live)', item => item.damagedLive > 0),
        ...of('risk-high-work', 'Open high-priority work', item => item.openHighWorkOrders > 0),
        ...of('risk-failed', 'Failed inspection', item => item.failedInspections > 0),
      ];
    },
    details: asset => [
      ['Why', text(asset.source?.reasonText)],
      ['Asset category', text(asset.source?.category)],
      ['System class', text(asset.source?.systemClass)],
      ['Segment', text(asset.source?.segment)],
      ['Failed inspections', asset.source?.failedInspections || null],
      ['Open high-priority work orders', asset.source?.openHighWorkOrders || null],
      ['Damaged (live)', asset.source?.damagedLive || null],
    ],
  }),

  /**
   * The ACS demo cases: one synthetic incident → inspection → repair → QC/QA → claim lifecycle
   * each, pinned to a real incident's coordinates.
   *
   * An ordinary asset type, so the carousel, the rail, the mini-map and the map layer treat a demo
   * case exactly as they treat a work order. The one thing it does differently is say what it is:
   * the card's subtitle leads with SYNTHETIC DEMO, because a record this complete would otherwise
   * be the most convincing thing on the screen.
   */
  acsDemoCase: Object.freeze({
    id: 'acsDemoCase',
    label: 'Demo Case Validation',
    singular: 'Demo case',
    detailsTitle: 'Demo Case',
    icon: 'acsDemoCase',
    layerId: null,
    dateLabel: 'Reported',
    emptyMessage: 'No demo cases are loaded.',
    errorMessage: 'Unable to load the demo cases.',
    getDateKey: asset => maintenanceDateKey(asset.source?.createdDate),
    getCardDate: asset => maintenanceDate(asset.source?.createdDate),
    getTitle: asset => asset.id,
    getSubtitle: asset => ['SYNTHETIC DEMO', text(asset.source?.assetType),
      text(asset.source?.demoCase?.incident?.incidentType)].filter(Boolean).join(' · '),
    // The overall workflow state, derived by the validation engine — the same words the panel and
    // the dialog use, so one case reads the same wherever it appears.
    // The card has one status line and no room for a second, so the evidence indicator rides on
    // it: "Blocked at inspection · 4 missing, 2 recoverable" is what an operator scanning the
    // seven needs, and it costs no extra height.
    getCardStatus: asset => {
      const evaluation = asset.source?.evaluation;
      if (!evaluation) return null;
      const outlook = asset.source?.outlook;
      const evidence = !outlook ? null
        : outlook.missing
          ? `${outlook.missing} missing, ${outlook.recoverable} recoverable`
          : outlook.enrichment ? `${outlook.enrichment} related records` : null;
      return {
        label: [evaluation.presentation.label, evidence].filter(Boolean).join(' · '),
        tone: evaluation.presentation.tone,
      };
    },
    getStatus: asset => {
      const evaluation = asset.source?.evaluation;
      return evaluation ? { label: evaluation.presentation.label, tone: evaluation.presentation.tone } : null;
    },
    /** Narrow by where the case has got to, counted over whatever else is applied. */
    getFilters: (assets, counted = assets) => {
      const of = (id, label, group, match) => {
        const count = counted.filter(match).length;
        return assets.some(match) ? [{ id, label, group, count, match }] : [];
      };
      const group = key => asset => asset.source?.evaluation?.presentation?.group === key;
      const stage = key => asset => asset.source?.evaluation?.stages?.[key]?.status === 'FAILED';
      return [
        ...of('demo-blocked', 'Blocked or failed', 'State', group('blocked')),
        ...of('demo-open', 'Pending or in progress', 'State', group('open')),
        ...of('demo-closed', 'Closed', 'State', group('closed')),
        // "Failure", not "Failed at": the dropdown pluralises its own group name for the "All …"
        // option, and "All failed ats" is not English.
        ...of('demo-fail-inspection', 'Inspection failed', 'Failure', stage('INSPECTION')),
        ...of('demo-fail-repair', 'Repair failed', 'Failure', stage('REPAIR')),
        ...of('demo-fail-qcqa', 'QC/QA failed', 'Failure', stage('QCQA')),
        ...of('demo-fail-claim', 'Claim failed', 'Failure', stage('CLAIM')),
        ...of('demo-evidence-missing', 'Missing evidence', 'Evidence',
          asset => (asset.source?.outlook?.missing ?? 0) > 0),
        ...of('demo-evidence-recoverable', 'Recoverable from another system', 'Evidence',
          asset => (asset.source?.outlook?.recoverable ?? 0) > 0),
        ...of('demo-evidence-unresolved', 'Unresolved evidence', 'Evidence',
          asset => (asset.source?.outlook?.unresolved ?? 0) > 0),
      ];
    },
    getSearchText: asset => [asset.id, asset.source?.title, asset.source?.assetType,
      asset.source?.demoCase?.incident?.incidentType, asset.source?.status]
      .filter(Boolean).join(' ').toLowerCase(),
    details: asset => {
      const source = asset.source ?? {};
      const evaluation = source.evaluation;
      return [
        ['Data', 'SYNTHETIC DEMO DATA'],
        ['Incident type', text(source.demoCase?.incident?.incidentType)],
        ['Asset', text(source.demoCase?.asset?.assetName)],
        ['Stage', text(evaluation?.stages && Object.keys(evaluation.stages).find(key => evaluation.statuses[key] !== 'PASSED')) ?? 'Closed'],
        ['Source incident', text(source.related?.sourceIncidentId)],
        ['Corridor position', positionLabel(asset)],
      ];
    },
  }),

  overlane: Object.freeze({
    id: 'overlane',
    // The card omits status: it repeats the layer's own name on every card.
    getCardStatus: () => null,
    label: 'Overlane Structures',
    singular: 'Structure',
    detailsTitle: 'Overlane Structure Details',
    icon: 'gantry',
    layerId: 'overlane',
    // Keeps the sign-structure panel it already has.
    legacyDetailsPanel: true,
    emptyMessage: 'No overlane structures are available in the current dataset.',
    errorMessage: 'Unable to load overlane structures.',
    getTitle: asset => asset.name,
    getSubtitle: asset => positionLabel(asset),
    getStatus: asset => {
      const kind = text(asset.source?.structureType);
      return kind ? { label: kind, tone: 'muted' } : null;
    },
    details: asset => [
      ['Structure', text(asset.source?.id)],
      ['Type', text(asset.source?.structureType)],
      ['Milepost', number(asset.source?.milepost) == null ? null : Number(asset.source.milepost).toFixed(2)],
      ['Roadway', text(asset.source?.roadwayId)],
      ['HLID', text(asset.source?.hlid)],
    ],
  }),

  cantilever: Object.freeze({
    id: 'cantilever',
    getCardStatus: () => null,
    label: 'Cantilever Structures',
    singular: 'Structure',
    detailsTitle: 'Cantilever Structure Details',
    icon: 'gantry',
    layerId: 'cantilever',
    // Keeps the sign-structure panel it already has.
    legacyDetailsPanel: true,
    emptyMessage: 'No cantilever structures are available in the current dataset.',
    errorMessage: 'Unable to load cantilever structures.',
    getTitle: asset => asset.name,
    getSubtitle: asset => positionLabel(asset),
    getStatus: asset => {
      const kind = text(asset.source?.structureType);
      return kind ? { label: kind, tone: 'muted' } : null;
    },
    details: asset => [
      ['Structure', text(asset.source?.id)],
      ['Type', text(asset.source?.structureType)],
      ['Milepost', number(asset.source?.milepost) == null ? null : Number(asset.source.milepost).toFixed(2)],
      ['Roadway', text(asset.source?.roadwayId)],
      ['HLID', text(asset.source?.hlid)],
    ],
  }),

  unclassified: Object.freeze({
    id: 'unclassified',
    getCardStatus: () => null,
    label: 'Unclassified Structures',
    singular: 'Structure',
    detailsTitle: 'Structure Details',
    icon: 'gantry',
    layerId: 'unclassified',
    // Keeps the sign-structure panel it already has.
    legacyDetailsPanel: true,
    emptyMessage: 'No unclassified structures are available in the current dataset.',
    errorMessage: 'Unable to load unclassified structures.',
    getTitle: asset => asset.name,
    getSubtitle: asset => positionLabel(asset),
    getStatus: asset => {
      const kind = text(asset.source?.structureType);
      return kind ? { label: kind, tone: 'muted' } : null;
    },
    details: asset => [
      ['Structure', text(asset.source?.id)],
      ['Type', text(asset.source?.structureType)],
      ['Milepost', number(asset.source?.milepost) == null ? null : Number(asset.source.milepost).toFixed(2)],
      ['Roadway', text(asset.source?.roadwayId)],
      ['HLID', text(asset.source?.hlid)],
    ],
  }),
});

export const assetTypeConfig = type => ASSET_TYPES[type] ?? null;

/** Rows a details panel should render: the configured pairs, minus everything absent. */
export function detailRows(asset) {
  const config = asset ? assetTypeConfig(asset.assetType) : null;
  if (!config) return [];
  return config.details(asset).filter(([, value]) => text(value) !== null).map(([label, value]) => [label, String(value)]);
}

/**
 * Normalize a source record into the shape every surface consumes. `source` is kept whole, because
 * the details panel legitimately needs fields the normal shape does not carry.
 *
 * @param {object} input
 * @param {{lon: number, lat: number}[]} [centerline] used to place assets with no milepost field
 */
export function normalizeAsset({ id, assetType, name, longitude, latitude, milepost, geometry, source },
  centerline, distances) {
  const coordinates = Number.isFinite(longitude) && Number.isFinite(latitude)
    ? Object.freeze({ longitude, latitude }) : null;
  // Two different measurements, deliberately never merged. `milepost` is FDOT's, and only exists
  // where the dataset publishes one. `corridorMiles` is measured along our own centerline geometry.
  // They are NOT the same scale: checked against the bridge dataset, the measured distance runs
  // about 3.0 miles ahead of the published milepost (spread 0.41 mi), because FDOT's mileposts do
  // not originate at the west end of this centerline. Printing one as the other would invent
  // precision, so the UI labels them differently and the rail positions by fraction, not by miles.
  const position = coordinates && centerline?.length
    ? corridorPositionOf(coordinates.longitude, coordinates.latitude, centerline, distances)
    : { milepost: null, offsetM: null, fraction: null };
  return Object.freeze({
    id: String(id),
    assetType,
    name: text(name) ?? String(id),
    coordinates,
    geometry: geometry ?? null,
    /** FDOT milepost, or null when the dataset does not publish one. Never derived. */
    milepost: number(milepost),
    /** Distance along the corridor centerline, in miles. Geometry, not an FDOT milepost. */
    corridorMiles: position.milepost,
    /** 0..1 along the corridor — what the position rail lays out with. */
    corridorFraction: position.fraction,
    /** How far off the centerline the asset sits; large values mean the projection means little. */
    corridorOffsetM: position.offsetM,
    source: source ?? null,
  });
}

/** The corridor position to show, labelled for whichever measurement it actually is. */
/**
 * Where a live event sits on the corridor, in Live Ops terms: the carriageway the source named and
 * the section it resolved to. Null when the event carries no enrichment, so callers keep whatever
 * they showed before.
 */
export function liveOpsPlace(asset) {
  const ops = asset?.source?.liveOps;
  if (!ops) return null;
  if (ops.carriageway === 'EXPRESS') return ops.direction ? `I-595 Express · ${ops.direction}` : 'I-595 Express';
  if (ops.carriageway === 'UNKNOWN') return 'Carriageway unresolved';
  return ops.sectionLabel ?? null;
}

export function positionLabel(asset) {
  if (asset?.milepost != null) return `MP ${asset.milepost.toFixed(1)}`;
  if (asset?.corridorMiles != null) return `${asset.corridorMiles.toFixed(1)} mi along corridor`;
  return null;
}
