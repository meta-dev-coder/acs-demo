/**
 * What the current Autodesk credentials can actually read in the mapped ACC project.
 *
 * Each capability is probed with one read-only GET and reported with what happened, not with what the API
 * documentation promises. Nothing is created, changed or deleted. The audit runs only when asked (it spends ACC
 * request quota) and its result is stored with the time it ran.
 */
import { PROVENANCE } from '../src/model/provenance.js';

/** ACC's construction APIs take the project id without the Data Management "b." prefix. */
export const accProjectId = dmProjectId => String(dmProjectId ?? '').replace(/^b\./, '');

export const CAPABILITY_PROBES = Object.freeze([
  { id: 'docs', label: 'Docs: folders, files and versions (Data Management)', needed: 'Folder tree, file inventory, version history, IFC retrieval',
    path: ({ hubId, projectId }) => `/project/v1/hubs/${encodeURIComponent(hubId)}/projects/${encodeURIComponent(projectId)}/topFolders` },
  { id: 'reviews', label: 'Docs reviews and approvals', needed: 'Authorised revision, pending approvals (Document Controller)',
    path: ({ accId }) => `/construction/reviews/v1/projects/${accId}/reviews?limit=1` },
  { id: 'transmittals', label: 'Transmittals', needed: 'Superseded recipients and acknowledgements',
    path: ({ accId }) => `/construction/transmittals/v1/projects/${accId}/transmittals?limit=1` },
  { id: 'issues', label: 'Issues', needed: 'Coordination issue owners and status',
    path: ({ accId }) => `/construction/issues/v1/projects/${accId}/issues?limit=1` },
  { id: 'modelCoordination', label: 'Model Coordination (model sets and clashes)', needed: 'Clash results inside ACC',
    path: ({ accId }) => `/bim360/modelset/v3/containers/${accId}/modelsets` },
  { id: 'submittals', label: 'Submittals', needed: 'Submittal approval (not delivery) for procurement items',
    path: ({ accId }) => `/construction/submittals/v2/projects/${accId}/items?limit=1` },
  { id: 'projectUsers', label: 'Project members (Admin)', needed: 'Responsible owners from the project directory',
    path: ({ accId }) => `/construction/admin/v1/projects/${accId}/users?limit=1` },
]);

/** Capabilities with no public APS endpoint known to this application; reported, not probed. */
export const NOT_PROBED = Object.freeze([
  { id: 'schedule', label: 'Construction schedule (ACC Build Schedule)', needed: 'Activities, dates and logic for the construction look-ahead', availability: 'not_integrated',
    note: 'ACC Build has a Schedule tool; this application does not integrate it yet. In this project the "05 - Project Controls / Construction Schedule" folder holds only a placeholder note, so the schedule is an imported register.' },
  { id: 'midp', label: 'MIDP / deliverables register', needed: 'Expected deliverables with due and site need dates', availability: 'external',
    note: 'ACC has no MIDP object; the "00 - Project Standards / MIDP and TIDP" folder holds only a placeholder note. Supported as an imported register.' },
  { id: 'procurement', label: 'Procurement register', needed: 'Purchase orders and delivery forecasts', availability: 'external',
    note: 'Not an ACC Docs capability; the "05 - Project Controls / Procurement Register" folder holds only a placeholder note. Supported as an imported register.' },
  { id: 'clashReports', label: 'Clash reports (files)', needed: 'Exported coordination results (BCF / report)', availability: 'no_data',
    note: 'The "06 - BIM Coordination / Clash Reports" folder holds only a placeholder note; no clash export is in the project. Model Coordination itself is probed above.' },
]);

/**
 * What a capability result means for this project. A refused request does not prove ACC lacks the capability:
 * Autodesk's 403 does not distinguish missing permission from a product the subscription does not include, and an app
 * (two-legged) token is refused by APIs that work for a signed-in user.
 */
export const AVAILABILITY = Object.freeze({
  accessible: 'Supported and accessible',
  permission_or_subscription: 'Supported; restricted by permission or subscription (Autodesk does not say which)',
  authentication: 'Supported; needs a signed-in user or another token scope (not yet tested that way)',
  no_data: 'Data not present in this project',
  not_integrated: 'Capability exists; not yet integrated in this application',
  external: 'Requires an external system or an imported register',
  undetermined: 'Not determined (temporary or unexpected error)',
});
const AVAILABILITY_OF_CAUSE = { none: 'accessible', permission_or_entitlement: 'permission_or_subscription', token_type: 'authentication', scope: 'authentication', auth: 'authentication', not_enabled: 'no_data', rate_limit: 'undetermined', other: 'undetermined' };
export const availabilityOf = probe => probe.availability ?? AVAILABILITY_OF_CAUSE[probe.cause] ?? 'undetermined';

/** An APS client error as a capability outcome. */
/** Why a probe failed, as far as Autodesk's answer tells us. A bare 403 does not say permission or licence. */
export const CAUSE_LABEL = Object.freeze({
  none: 'Works', rate_limit: 'Rate limit (temporary)', token_type: 'Needs a signed-in user token', scope: 'App scope not granted',
  permission_or_entitlement: 'Permission or product entitlement (Autodesk does not say which)', not_enabled: 'Not enabled or no data for this project', auth: 'Not signed in', other: 'Other error',
});
const CAUSE_OF = { available: 'none', throttled: 'rate_limit', user_token_required: 'token_type', unsupported_context: 'token_type', scope_missing: 'scope',
  forbidden: 'permission_or_entitlement', not_available: 'not_enabled', not_signed_in: 'auth', error: 'other' };

export function outcomeOf(error, options = {}) {
  const outcome = rawOutcome(error, options);
  return { ...outcome, cause: CAUSE_OF[outcome.status] ?? 'other' };
}

function rawOutcome(error, { authMode = 'user', baseline = false } = {}) {
  if (!error) return { status: 'available', detail: 'Read succeeded.' };
  const message = String(error.message ?? '');
  if (error.code === 'RATE_LIMITED') return { status: 'throttled', detail: 'ACC request quota exceeded; run the audit again later.' };
  // Docs answered with the same token, so a 401 from another API is that API refusing this kind of token, not an expired sign-in.
  if ((error.code === 'TOKEN_EXPIRED' || error.code === 'NOT_AUTHENTICATED') && !baseline && authMode === 'app') {
    return { status: 'user_token_required', detail: 'Refused the APS app (two-legged) token (401). This API needs a signed-in user\'s token.' };
  }
  if (error.code === 'TOKEN_EXPIRED' || error.code === 'NOT_AUTHENTICATED') return { status: 'not_signed_in', detail: message };
  if (error.code === 'MISSING_SCOPE') return { status: 'scope_missing', detail: message };
  if (error.code === 'NOT_FOUND') return { status: 'not_available', detail: `Not found for this project (API not enabled, wrong product or no data): ${message}` };
  if (error.code === 'FORBIDDEN' || error.code === 'HUB_INACCESSIBLE') return { status: 'forbidden', detail: message };
  if (/answered 400/.test(message)) return { status: 'unsupported_context', detail: `Request refused (400). Often means the API needs a signed-in user (3-legged) rather than app access: ${message}` };
  return { status: 'error', detail: message };
}

export async function auditCapabilities({ client, pace, hubId, projectId, authMode, now = Date.now }) {
  const accId = accProjectId(projectId);
  const results = [];
  for (const probe of CAPABILITY_PROBES) {
    let error = null;
    try { await pace(() => client.get(probe.path({ hubId, projectId, accId }), probe.label)); } catch (caught) { error = caught; }
    const baseline = probe.id === 'docs';
    results.push({ id: probe.id, label: probe.label, needed: probe.needed, ...outcomeOf(error, { authMode, baseline }) });
    // Only the baseline (Docs) failing on authentication means the credentials themselves are unusable.
    if (baseline && error && ['TOKEN_EXPIRED', 'NOT_AUTHENTICATED'].includes(error.code)) break;
  }
  return {
    checkedAt: new Date(now()).toISOString(),
    authMode,
    provenance: PROVENANCE.LIVE_ACC,
    note: authMode === 'app'
      ? 'Probed with the APS app\'s own (two-legged) token. Some ACC APIs answer differently for a signed-in user.'
      : 'Probed with the signed-in user\'s token; results reflect that user\'s ACC permissions.',
    probes: results,
    notProbed: NOT_PROBED,
  };
}
