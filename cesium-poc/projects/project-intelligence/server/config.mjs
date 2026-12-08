/**
 * Project Intelligence: server configuration.
 *
 * Nothing here is an identifier of a real ACC object. The ACC project is chosen by a person (or suggested by
 * name, then confirmed) and stored in the mapping file; hub, project, item and version ids are always discovered
 * through APS at run time, per Project Intelligence project. The VTT demonstration file names are in adapters/vtt.mjs.
 */
import { fileURLToPath } from 'node:url';

export const PI_API_BASE = '/api/project-intelligence';

/** An ACC project name offered as a suggestion when PI_ACC_PROJECT_NAME is set. A suggestion only: a person confirms. */
export const DEFAULT_ACC_PROJECT_NAME = '';

export const DEFAULT_DATA_DIR = fileURLToPath(new URL('../../../.data/project-intelligence/', import.meta.url));

/**
 * Disciplines offered as suggestions when a person configures a project's models. A project may use any other name
 * (custom disciplines); nothing in the runtime requires a particular set or count of models.
 */
export const DISCIPLINES = Object.freeze(['Architecture', 'Structural', 'Mechanical', 'HVAC', 'Electrical', 'Plumbing', 'Fire Protection', 'MEP / Building Services', 'Civil', 'Landscape']);

export function loadPiConfig(env = process.env) {
  const trimmed = value => String(value ?? '').trim();
  return {
    projectNameHint: trimmed(env.PI_ACC_PROJECT_NAME) || DEFAULT_ACC_PROJECT_NAME,
    dataDir: trimmed(env.PI_DATA_DIR) || DEFAULT_DATA_DIR,
    /** Upper bound on the folders one sync walks, so a huge project cannot run for minutes. */
    maxFolders: Number(env.PI_MAX_FOLDERS) > 0 ? Number(env.PI_MAX_FOLDERS) : 400,
    /** Largest IFC the server downloads and converts. */
    maxModelBytes: Number(env.PI_MAX_MODEL_BYTES) > 0 ? Number(env.PI_MAX_MODEL_BYTES) : 400_000_000,
  };
}
