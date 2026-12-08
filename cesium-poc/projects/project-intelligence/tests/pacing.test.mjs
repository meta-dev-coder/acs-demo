import { strict as assert } from 'node:assert';
import test from 'node:test';
import { ApsError } from '../../../shared/server/aps/oauth.mjs';
import { createPacer, isCapacityError } from '../server/pacing.mjs';

const capacity = () => new ApsError('FORBIDDEN', 403, 'Autodesk refused access to a project folder: API request capacity exceeded.');

test('ACC\'s 403 "API request capacity exceeded" is a capacity error, other 403s are not', () => {
  assert.equal(isCapacityError(capacity()), true);
  assert.equal(isCapacityError(new ApsError('RATE_LIMITED', 429, 'x')), true);
  assert.equal(isCapacityError(new ApsError('FORBIDDEN', 403, 'Autodesk refused access to hub: not a member')), false);
});

test('a capacity refusal is waited out and retried', async () => {
  const waits = [];
  const pacer = createPacer({ minGapMs: 0, backoffMs: [10, 20], sleep: async ms => { waits.push(ms); }, now: () => 0 });
  let calls = 0;
  const result = await pacer.run(async () => { calls += 1; if (calls < 3) throw capacity(); return 'ok'; });
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(waits, [10, 20]);
  assert.equal(pacer.stats().throttledCount, 2);
});

test('after the last backoff it reports RATE_LIMITED, never a permission problem', async () => {
  const pacer = createPacer({ minGapMs: 0, backoffMs: [1], sleep: async () => {}, now: () => 0 });
  await assert.rejects(pacer.run(async () => { throw capacity(); }), error => error.code === 'RATE_LIMITED' && error.status === 429);
});

test('other errors pass through untouched and do not block the queue', async () => {
  const pacer = createPacer({ minGapMs: 0, sleep: async () => {}, now: () => 0 });
  await assert.rejects(pacer.run(async () => { throw new ApsError('NOT_FOUND', 404, 'gone'); }), { code: 'NOT_FOUND' });
  assert.equal(await pacer.run(async () => 42), 42);
});

test('requests run one at a time, in order', async () => {
  const pacer = createPacer({ minGapMs: 0, sleep: async () => {}, now: () => 0 });
  const log = [];
  let active = 0, maxActive = 0;
  const task = id => async () => { active += 1; maxActive = Math.max(maxActive, active); await new Promise(r => setTimeout(r, 5)); log.push(id); active -= 1; return id; };
  await Promise.all([1, 2, 3].map(id => pacer.run(task(id))));
  assert.deepEqual(log, [1, 2, 3]);
  assert.equal(maxActive, 1);
});
