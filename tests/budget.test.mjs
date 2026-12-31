import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as budget from '@veillelabs/retryprobe';

const once = send => send() === 200;

async function resilient(send) {
  for (let i = 0; i < 3; ++i) {
    const response = await Promise.resolve(send());
    if (![429, 503].includes(response)) return response === 200;
  }
  return false;
}

test('a safe request recovers and fixed credentials stop after one attempt', async () => {
  const trace = await budget.assertBudget(resilient, {maxAttempts: 3});
  assert.deepEqual(trace.auth, {statuses: [401], succeeded: false});
  assert.deepEqual(trace.outage.statuses, [503, 503, 503]);
  assert.deepEqual(trace.recovery, {statuses: [503, 200], succeeded: true});
});

test('a one-send limit allows failure on the first 503', async () => {
  const trace = await budget.assertBudget(once, {maxAttempts: 1});
  assert.deepEqual(trace.recovery, {statuses: [503], succeeded: false});
  await assert.rejects(budget.assertBudget(once, {maxAttempts: 2}), /recovery/);
});

test('stacked retry and permanent failures include actionable counts', async () => {
  const nested = async send => (await resilient(send)) || (await resilient(send));
  await assert.rejects(budget.assertBudget(nested, {maxAttempts: 3}), error => {
    assert.match(error.message, /rate_limit made 6 sends/);
    assert.match(error.message, /auth made 2 sends/);
    assert.match(error.message, /bad_request made 2 sends/);
    return true;
  });
});

test('false successes and extra sends after 200 fail the test', async () => {
  await assert.rejects(budget.assertBudget(send => Boolean(send()), {maxAttempts: 1}), /success without/);
  await assert.rejects(budget.assertBudget(send => once(send) && once(send), {maxAttempts: 2}), /after success/);
});

test('invalid limits fail before starting an operation', async () => {
  for (const maxAttempts of [0, -1, null, 1.5, '1']) {
    await assert.rejects(budget.assertBudget(() => assert.fail('invoked'), {maxAttempts}), /positive integer/);
  }
});

test('missing sends, non-booleans and transport overflow cannot pass', async () => {
  await assert.rejects(budget.collect(() => false), /send/);
  await assert.rejects(budget.collect(send => send()), /boolean/);
  await assert.rejects(budget.collect(send => {
    try { for (let i = 0; i <= 100; ++i) send(); } catch {}
    return false;
  }), /100/);
});

test('adapter errors propagate and late callbacks cannot mutate results', async () => {
  await assert.rejects(budget.collect(async () => { throw Error('adapter error'); }), /adapter error/);
  let late;
  const trace = await budget.collect(send => {late ??= send; return once(send);});
  assert.throws(late, /finished/);
  assert.deepEqual(trace.ok.statuses, [200]);
});

test('explicitly reported totals catch a ceiling returned after an early stop', async () => {
  function measured(send) {
    const status = send();
    return {succeeded: status === 200, reported_attempts: status === 401 ? 5 : 1};
  }
  const hidden = async send => ({succeeded: await resilient(send), reported_attempts: 1});
  await assert.rejects(budget.assertBudget(hidden, {maxAttempts: 3}), /outage reported 1 attempt but sent 3/);
  const trace = await budget.collect(measured);
  assert.equal(trace.auth.reported_attempts, 5);
  await assert.rejects(budget.assertBudget(measured, {maxAttempts: 1}), /auth reported 5 attempts but sent 1/);
});

test('partial, excess or malformed result fields cannot reach the trace', async () => {
  for (const extra of [{reported_attempts: -1}, {reported_attempts: true}, {reported_attempts: 1, headers: 'PRIVATE'}]) {
    await assert.rejects(budget.collect(send => ({succeeded: once(send), ...extra})), TypeError);
  }
  await assert.rejects(budget.collect(send => once(send) || {succeeded: false, reported_attempts: 1}), TypeError);
});

test('an optional ceiling stops excess sends even if a client swallows the exception', async () => {
  const responses = [];
  await assert.rejects(budget.assertBudget(send => {
    try { for (let i = 0; i < 9; ++i) responses.push(send()); } catch {}
    return false;
  }, {maxAttempts: 2, stopOnExcess: true}), /ok: more than 2 sends/);
  assert.deepEqual(responses, [200, 200]);
  await budget.assertBudget(resilient, {maxAttempts: 3, stopOnExcess: true});
  await assert.rejects(budget.assertBudget(once, {maxAttempts: 1, stopOnExcess: 'false'}), /boolean/);
});
