/** Splits a large converted GLB into display parts (glbParts.mjs) off the main thread, writing part-<id>.glb files. */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { splitGlb } from './glbParts.mjs';

try {
  const { dir } = workerData;
  const { elements } = JSON.parse(readFileSync(join(dir, 'elements.json'), 'utf8'));
  const classByFeature = new Map(elements.filter(e => e.featureId !== null && e.featureId !== undefined).map(e => [e.featureId, e.ifcClass]));
  const parts = splitGlb(readFileSync(join(dir, 'model.glb')), id => classByFeature.get(id));
  const manifest = parts.map(({ glb, ...part }) => {
    const file = `part-${part.id}.glb`;
    writeFileSync(join(dir, `${file}.part`), glb);
    renameSync(join(dir, `${file}.part`), join(dir, file));
    return { ...part, file, bytes: glb.length };
  });
  parentPort.postMessage({ ok: true, parts: manifest });
} catch (error) {
  parentPort.postMessage({ ok: false, message: String(error?.stack ?? error) });
}
