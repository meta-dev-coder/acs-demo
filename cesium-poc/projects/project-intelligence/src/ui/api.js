/**
 * The browser's client for /api/project-intelligence/*. Errors keep the server's code, message and hint.
 * Every request names the active Project Intelligence project (x-pi-project), so a page never reads another project's
 * data; an administrator key entered in Settings is sent for this browser session only.
 */
export const PI_API = '/api/project-intelligence';
let activeProject = null;
export const setActiveProject = id => { activeProject = id || null; };
export const getActiveProject = () => activeProject;
const ADMIN_KEY = 'pi.adminKey';
export const setAdminKey = key => { try { if (key) sessionStorage.setItem(ADMIN_KEY, key); else sessionStorage.removeItem(ADMIN_KEY); } catch { /* not kept */ } };
const adminKey = () => { try { return sessionStorage.getItem(ADMIN_KEY); } catch { return null; } };

export class PiRequestError extends Error {
  constructor(code, status, message, hint = null) { super(message); this.code = code; this.status = status; this.hint = hint; }
}

export async function piRequest(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`${PI_API}${path}`, {
      method, credentials: 'same-origin',
      headers: { accept: 'application/json', ...(method === 'GET' ? {} : { 'content-type': 'application/json' }),
        ...(activeProject ? { 'x-pi-project': activeProject } : {}), ...(adminKey() ? { 'x-pi-admin-key': adminKey() } : {}) },
      body: body === undefined ? (method === 'GET' ? undefined : '{}') : JSON.stringify(body),
    });
  } catch (error) {
    throw new PiRequestError('NETWORK', 0, `The application server could not be reached (${error?.message ?? error}).`);
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 404 && !json?.error) {
      throw new PiRequestError('API_NOT_MOUNTED', 404, 'The Project Intelligence API is not available on this server.',
        'It is mounted by the dev server (npm run dev) and npm run api. Restart the dev server after updating.');
    }
    throw new PiRequestError(json?.error?.code ?? `HTTP_${response.status}`, response.status, json?.error?.message ?? `The server answered ${response.status}.`, json?.error?.hint ?? null);
  }
  return json;
}

export const contentUrl = (itemId, versionId, download = false) =>
  `${PI_API}/acc/items/${encodeURIComponent(itemId)}/versions/${encodeURIComponent(versionId)}/content${download ? '?download=1' : ''}`;
