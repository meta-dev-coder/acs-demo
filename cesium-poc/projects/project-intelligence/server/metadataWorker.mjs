/** Worker: extracts IFC element metadata (requirements/metadata.mjs) from a cached source IFC into metadata.json. */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { extractMetadata } from './requirements/metadata.mjs';

try {
  const { sourcePath, outPath } = workerData;
  const result = await extractMetadata(readFileSync(sourcePath), { onProgress: f => parentPort.postMessage({ progress: f }) });
  writeFileSync(`${outPath}.part`, JSON.stringify(result));
  renameSync(`${outPath}.part`, outPath);
  parentPort.postMessage({ ok: true, elementCount: result.elementCount, durationMs: result.durationMs, rssMb: Math.round(process.memoryUsage().rss / 1e6) });
} catch (error) { parentPort.postMessage({ ok: false, code: 'METADATA_FAILED', message: String(error?.message ?? error) }); }
