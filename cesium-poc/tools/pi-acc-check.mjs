/**
 * `node tools/pi-acc-check.mjs [--project ID] [--map] [--sync] [--models] [--capabilities]`: Project Intelligence against the real
 * ACC project, without a browser. Starts the same API the dev server mounts on an ephemeral local port, with
 * APS_AUTH_MODE=app (the APS app's own token, so no Autodesk sign-in is needed), and calls its routes.
 *
 * Phase 2.4: every call works on ONE Project Intelligence project (--project, default: the server's default project).
 * Read-only towards ACC. --map connects that project to the ACC project named by PI_ACC_PROJECT_NAME, --sync
 * re-reads its folders, --models converts the models configured for it in Project setup (cached per version), and
 * --capabilities probes which ACC APIs these credentials can read. Prints no credential or token.
 */
import { createServer } from 'node:http';
import { loadServerEnv } from '../shared/server/loadEnv.mjs';
import { createApsApi } from '../projects/seagirt/server/aps/api.mjs';
import { createProjectIntelligenceApi } from '../projects/project-intelligence/server/api.mjs';

loadServerEnv();
const args = new Set(process.argv.slice(2));
const env = { ...process.env, APS_AUTH_MODE: 'app' };
const quiet = { log() {}, info() {}, warn: console.warn, error: console.error };
const aps = createApsApi({ env, logger: quiet });
const pi = createProjectIntelligenceApi({ aps, env, logger: console });
const server = createServer((req, res) => aps.middleware(req, res, () => pi.middleware(req, res, () => { res.statusCode = 404; res.end(); })));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/api/project-intelligence`;
const projectArg = process.argv.includes('--project') ? process.argv[process.argv.indexOf('--project') + 1] : null;
const call = async (method, path, body) => {
  const headers = { ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), ...(projectArg ? { 'x-pi-project': projectArg } : {}) };
  const response = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(`${method} ${path} → ${response.status} ${json.error?.code}: ${json.error?.message}`), { json });
  return json;
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

try {
  let status = await call('GET', '/status');
  console.log(`connection: ${status.acc.state} (${status.acc.authMode})   mapping: ${status.mapping ? status.mapping.projectName : 'none'}`);
  if (args.has('--map')) {
    const discovered = await call('GET', '/acc/projects');
    for (const hub of discovered.hubs) console.log(`hub ${hub.name}: ${hub.projects.map(p => `${p.name}${p.suggested ? ' (suggested)' : ''}`).join(' | ')}`);
    const hub = discovered.hubs.find(h => h.projects.some(p => p.suggested));
    const project = hub?.projects.find(p => p.suggested);
    if (!project) throw new Error(`No project named "${discovered.projectNameHint}".`);
    const { mapping } = await call('PUT', '/acc/mapping', { hubId: hub.id, projectId: project.id });
    console.log(`mapped: ${mapping.projectName} in ${mapping.hubName}`);
  }
  if (args.has('--sync')) {
    const t0 = Date.now();
    const result = await call('POST', '/acc/sync');
    console.log(`sync: ${result.status.files} files, ${result.status.foldersWalked} folders, truncated=${result.status.truncated}, throttled=${result.status.throttled}, ${Date.now() - t0} ms`);
    console.log(JSON.stringify(result.summary, null, 1));
  }
  if (args.has('--capabilities')) {
    const { capabilities } = await call('GET', '/acc/capabilities?refresh=1');
    for (const probe of capabilities.probes) console.log(`capability ${probe.id}: ${probe.status} — ${probe.detail}`);
  }
  if (args.has('--models')) {
    let { models } = await call('GET', '/models');
    for (const model of models) {
      console.log(`${model.code}: ${model.status} ${model.item ? `${model.item.folderPath.join(' / ')} v${model.item.latestVersion?.versionNumber} ${model.item.latestVersion?.storageSize} B` : ''} → ${model.conversion.state}`);
      if (model.status === 'found' && model.conversion.state !== 'ready') await call('POST', `/models/${model.code}/prepare${args.has('--force') ? '?force=1' : ''}`);
    }
    for (let i = 0; i < 360; i += 1) {
      ({ models } = await call('GET', '/models'));
      if (!models.some(model => model.conversion.state === 'running')) break;
      await sleep(5000);
    }
    for (const model of models) {
      const c = model.conversion;
      console.log(`${model.code}: ${c.state}${c.diagnostics ? ` ${c.diagnostics.schema}, ${c.diagnostics.withGeometry}/${c.diagnostics.elements} with geometry, ${c.diagnostics.triangles} triangles, GLB ${c.diagnostics.glbBytes} B, ${c.diagnostics.durationMs} ms, unit ×${c.diagnostics.lengthUnitScale}` : ''}${c.error ? ` ${c.error.code}: ${c.error.message}` : ''}`);
    }
    const federation = await call('GET', '/federation');
    console.log(`federation: ${federation.status} (reference ${federation.reference}); frame ${federation.frame?.kind}, shared translation ${JSON.stringify(federation.frame?.sharedTranslation)}`);
    for (const check of federation.checks) console.log(`  [${check.status}] ${check.label}: ${check.detail}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  server.close();
}
