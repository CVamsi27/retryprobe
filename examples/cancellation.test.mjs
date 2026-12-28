// Replace request() with an adapter for your retry loop. Keep the mock provider
// deliberately unaware of cancellation so the test observes every invocation.
import assert from 'node:assert/strict';
import {test} from 'node:test';

async function request({signal, send, backoff}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    if (await send() === 200) return true;
    if (attempt === 0) await backoff();
  }
  return false;
}

function scenario({cancelDuringBackoff = false} = {}) {
  const controller = new AbortController();
  const calls = [];
  const input = {
    signal: controller.signal,
    async send() {
      const status = calls.length === 0 ? 503 : 200;
      calls.push(status);
      return status;
    },
    async backoff() {
      if (cancelDuringBackoff) controller.abort();
    },
  };
  return {controller, calls, input};
}

test('a live request recovers after one transient failure', async () => {
  const {calls, input} = scenario();
  assert.equal(await request(input), true);
  assert.deepEqual(calls, [503, 200]);
});

test('a previously cancelled request never reaches the provider', async () => {
  const {controller, calls, input} = scenario();
  controller.abort();
  await assert.rejects(request(input), error => error === input.signal.reason);
  assert.deepEqual(calls, []);
});

test('cancelling during backoff prevents a second provider call', async () => {
  const {calls, input} = scenario({cancelDuringBackoff: true});
  await assert.rejects(request(input), error => error === input.signal.reason);
  assert.equal(input.signal.aborted, true);
  assert.deepEqual(calls, [503]);
});
