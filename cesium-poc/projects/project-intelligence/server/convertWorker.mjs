/**
 * Runs the shared IFC converter (shared/server/ifc/convert.mjs, web-ifc) off the main thread. web-ifc's geometry
 * streaming is synchronous; a large building model converted on the server's main thread would stall every other
 * request (including the dev server's own) for the whole conversion.
 */
import { readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { convertIfc } from '../../../shared/server/ifc/convert.mjs';

try {
  const bytes = readFileSync(workerData.sourcePath);
  const result = await convertIfc(bytes, workerData.options);
  parentPort.postMessage({ ok: true, glb: result.glb, elements: result.elements, diagnostics: result.diagnostics });
} catch (error) {
  parentPort.postMessage({ ok: false, code: error?.code ?? 'CONVERSION_FAILED', message: String(error?.message ?? error) });
}
