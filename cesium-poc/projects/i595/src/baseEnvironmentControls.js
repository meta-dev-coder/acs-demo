/**
 * Base Environment selector — a mutually exclusive radio group that lives *outside* DataLayer,
 * because it changes the world the corridor is drawn on, not which corridor data is drawn.
 *
 * All tileset lifecycle lives in basePhotorealistic3D.js; this module only reflects its state in
 * the DOM and reverts the selection when Google tiles cannot be shown.
 */
import { BASE_ENVIRONMENTS, DEFAULT_BASE_ENVIRONMENT } from '../../../shared/src/basePhotorealistic3D.js';

const LABELS = {
  [BASE_ENVIRONMENTS.SATELLITE]: 'Satellite / Existing Basemap',
  [BASE_ENVIRONMENTS.GOOGLE_PHOTOREALISTIC_3D]: 'Google Photorealistic 3D',
};

/** On the map the switch shares the top edge with the navigation toolbar, so the names are short.
 *  The full names stay as the accessible label. */
const SHORT_LABELS = {
  [BASE_ENVIRONMENTS.SATELLITE]: 'Satellite',
  [BASE_ENVIRONMENTS.GOOGLE_PHOTOREALISTIC_3D]: 'Google 3D',
};

/**
 * @param {HTMLElement} container
 * @param {ReturnType<import('../../../shared/src/basePhotorealistic3D.js').createGooglePhotorealistic3DService>} service
 * @param {{onFirstActivation?: () => void, onFlyRequest?: () => void, variant?: 'panel' | 'bar'}} [hooks]
 *   `bar` renders the same controls as a compact segmented switch for the top of the map, where
 *   changing the world you are looking at does not require opening a layer tree first.
 */
export function installBaseEnvironmentControls(container, service, { onFirstActivation, onFlyRequest, variant = 'panel' } = {}) {
  const bar = variant === 'bar';
  const group = document.createElement(bar ? 'div' : 'details');
  group.className = bar ? 'base-environment base-environment--bar' : 'base-environment';
  if (!bar) group.open = true;
  group.innerHTML = `${bar ? '' : '<summary>Map</summary>'}
    <fieldset class="base-environment-options">
      <legend>Base Environment</legend>
      <label title="${LABELS.SATELLITE}"><input type="radio" name="base-environment" value="${BASE_ENVIRONMENTS.SATELLITE}" aria-label="${LABELS.SATELLITE}" checked><span>${bar ? SHORT_LABELS.SATELLITE : LABELS.SATELLITE}</span></label>
      <label title="${LABELS.GOOGLE_PHOTOREALISTIC_3D}"><input type="radio" name="base-environment" value="${BASE_ENVIRONMENTS.GOOGLE_PHOTOREALISTIC_3D}" aria-label="${LABELS.GOOGLE_PHOTOREALISTIC_3D}"><span>${bar ? SHORT_LABELS.GOOGLE_PHOTOREALISTIC_3D : LABELS.GOOGLE_PHOTOREALISTIC_3D}</span></label>
    </fieldset>
    <p class="base-environment-status" role="status"></p>`;
  if (bar) {
    const glyphs = ['<path d="m3 15 5-6 4 5 3-3 6 7H3z"/><circle cx="16" cy="6" r="2"/>', '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/>'];
    [...group.querySelectorAll('label')].forEach((label, index) => {
      label.title = label.querySelector('input').getAttribute('aria-label');
      label.querySelector('span').innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24">${glyphs[index]}</svg>`;
    });
  }
  container.append(group);

  const radios = new Map([...group.querySelectorAll('input[name="base-environment"]')].map(input => [input.value, input]));
  const status = group.querySelector('.base-environment-status');
  let current = DEFAULT_BASE_ENVIRONMENT, flown = false, busy = false;

  const select = value => { radios.get(value).checked = true; };

  async function apply(next) {
    if (busy || next === current) return current;
    if (next === BASE_ENVIRONMENTS.SATELLITE) {
      service.disable();
      current = next;
      status.textContent = '';
      return current;
    }
    busy = true;
    // First activation downloads the tileset; say so rather than appearing to hang.
    status.textContent = service.isLoaded() ? '' : 'Loading Google Photorealistic 3D…';
    const result = await service.enable();
    busy = false;
    if (!result.ok) {
      // Keep the basemap that is actually on screen selected.
      status.textContent = result.message;
      select(BASE_ENVIRONMENTS.SATELLITE);
      current = BASE_ENVIRONMENTS.SATELLITE;
      return current;
    }
    current = next;
    // No caption for the working state — Cesium's own credit display carries Google's attribution.
    // `status` stays reserved for the failure messages above.
    status.textContent = '';
    // Keep the radio in step when the environment is set programmatically, not by a click.
    select(next);
    // Fly once, on first activation only — later toggles leave the camera where the user put it.
    if (!flown) { flown = true; onFirstActivation?.(); }
    return current;
  }

  for (const [value, input] of radios) input.onchange = () => { if (input.checked) void apply(value); };

  return {
    get environment() { return current; },
    /** Programmatic switch, used by tests and by any future keyboard/preset entry point. */
    set: apply,
    destroy() { group.remove(); },
  };
}
