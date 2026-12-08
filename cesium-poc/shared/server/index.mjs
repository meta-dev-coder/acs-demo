/**
 * Standalone host for the live-event API (`npm run api`). In development the same handlers are
 * mounted straight into Vite (vite.config.js), so this entry point exists for deployments where
 * the map is served as static files and the FL511 poller runs as its own process.
 */
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadServerEnv } from './loadEnv.mjs';
import { loadConfig } from '../../projects/i595/server/config.mjs';
import { API_BASE } from '../../projects/i595/server/api.mjs';
import { createReadApiHandlers } from '../../projects/i595/server/readApiHandlers.mjs';
import { createConstructionApi } from '../../projects/construction/server/construction/api.mjs';
import { createApsApi } from '../../projects/seagirt/server/aps/api.mjs';
import { createIfcSpatialApi } from '../../projects/seagirt/server/ifcSpatial/api.mjs';
import { createGmailApi } from '../../projects/seagirt/server/gmail/api.mjs';
import { createInterpretApi } from '../../projects/seagirt/server/ifcSpatial/interpret.mjs';
import { createConverseApi } from '../../projects/seagirt/server/ifcSpatial/converse.mjs';
import { createProjectIntelligenceApi } from '../../projects/project-intelligence/server/api.mjs';

/** The Autodesk sign-in and the IFC Spatial Twin routes that use its session. */
function apsHandlers({ env, logger }) {
  const aps = createApsApi({ env, logger });
  const ifcSpatial = createIfcSpatialApi({ aps, logger });
  // Report emails through the user's Gmail: its own Google sign-in (server/gmail/), independent of APS.
  // Seagirt questions its rules did not understand, read by Claude (off unless SEAGIRT_ASK_LLM=on); before ifcSpatial.
  return [aps, createInterpretApi({ env, logger }), createConverseApi({ env, logger }), ifcSpatial, createGmailApi({ env, logger, reports: ifcSpatial.reportAccess }),
    // Project Intelligence reuses the same Autodesk sign-in.
    createProjectIntelligenceApi({ aps, env, logger })];
}

export function createApiServer({ config = loadConfig(), env = process.env, logger = console,
  /**
   * The Construction Integration Demo's API.
   *
   * Mounted here rather than in `readApiHandlers.mjs` because that module is also the EC2
   * live-dc host's handler list, and this project has no place on that host — it would open a
   * SQLite file there and needs a newer Node than that host is documented to carry.
   */
  construction = true,
  /** The Autodesk sign-in (/api/aps/*). Like construction, kept off the EC2 handler list. */
  aps = true } = {}) {
  const { handlers: readHandlers, stop: stopRead } = createReadApiHandlers({ config, env, logger });
  const constructionApi = construction ? createConstructionApi({ logger }) : null;
  const handlers = [...readHandlers, ...(constructionApi ? [constructionApi] : []), ...(aps ? apsHandlers({ env, logger }) : [])];
  /*
   * Phase 8B: the OpenProject background poller.
   *
   * Started here rather than inside the factory, so importing the module reaches no network and a
   * test that builds an API gets no timer. It is a no-op unless OPENPROJECT_AUTO_SYNC_ENABLED is
   * true and a token is configured, and `close()` awaits the cycle in flight so a shutdown cannot
   * cut one off mid-transaction.
   */
  constructionApi?.startAutoSync();
  const stop = async () => { await constructionApi?.close(); await stopRead(); };

  const server = createServer((request, response) => {
    (async () => {
      for (const handler of handlers) {
        if (await handler.handle(request, response)) return;
      }
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: `Not found. Try GET ${API_BASE}` }));
    })().catch(error => {
      logger.error?.('Unhandled request failure', error);
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'Internal error' }));
    });
  });
  return { server, stop };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadServerEnv();
  const config = loadConfig();
  const { server, stop } = createApiServer({ config });
  server.listen(config.port, () => console.log(`Live events API listening on http://127.0.0.1:${config.port}${API_BASE}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => { server.close(); stop().finally(() => process.exit(0)); });
  }
}
