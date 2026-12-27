import assert from 'node:assert/strict';
import {test} from 'node:test';
import {assertBudget} from '@veillelabs/retryprobe';
import {checkCompletion} from './demo-openai.mjs';

test('the SDK alone recovers within three sends', async () => {
  const cases = await assertBudget(checkCompletion, {maxAttempts: 3});
  assert.equal(cases.recovery.succeeded, true);
  assert.deepEqual(cases.auth.statuses, [401]);
  assert.deepEqual(cases.outage.statuses, [503, 503, 503]);
});

test('stacking a three-attempt wrapper exceeds the budget', async () => {
  await assert.rejects(
    assertBudget(send => checkCompletion(send, 3), {maxAttempts: 3}),
    /rate_limit made 9 sends/,
  );
});
