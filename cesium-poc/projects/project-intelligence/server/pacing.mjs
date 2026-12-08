/**
 * Paced, capacity-aware access to Autodesk Data Management.
 *
 * Verified against the "Project Intelligence POC" project: a burst of folder and version reads is refused with
 * HTTP 403 "API request capacity exceeded" (not 429), which the shared client reports as FORBIDDEN. Treating that as
 * a permission failure would tell the user to fix a Custom Integration that is fine. So every call here goes through
 * one queue: a minimum gap between requests, and a capacity refusal is waited out with backoff and retried, then
 * reported as RATE_LIMITED (never as a permission problem).
 */
import { ApsError } from '../../../shared/server/aps/oauth.mjs';

export const isCapacityError = error => error?.code === 'RATE_LIMITED'
  || (error?.status === 403 && /capacity exceeded|rate limit|too many requests/i.test(String(error?.message ?? '')));

const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function createPacer({ minGapMs = 200, backoffMs = [4000, 12000, 30000], sleep = realSleep, now = Date.now } = {}) {
  let tail = Promise.resolve();
  let last = 0;
  let throttledCount = 0;

  async function attempt(task) {
    for (let retry = 0; ; retry += 1) {
      const wait = last + minGapMs - now();
      if (wait > 0) await sleep(wait);
      last = now();
      try {
        return await task();
      } catch (error) {
        if (!isCapacityError(error)) throw error;
        throttledCount += 1;
        if (retry >= backoffMs.length) {
          throw new ApsError('RATE_LIMITED', 429, 'Autodesk refused the request: API request capacity exceeded.',
            'The ACC request quota is used up for now. Wait a minute and refresh again; nothing was changed.');
        }
        await sleep(backoffMs[retry]);
      }
    }
  }

  /** Runs `task` after every earlier one has finished (one request in flight at a time). */
  function run(task) {
    const result = tail.then(() => attempt(task));
    tail = result.catch(() => {});
    return result;
  }
  return { run, stats: () => ({ throttledCount }) };
}
