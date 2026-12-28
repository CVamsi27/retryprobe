import {assertBudget, collect, type Trace} from '@veillelabs/retryprobe';

const once: Trace = await assertBudget(send => send() === 200, {maxAttempts: 1});
const status: number = once.recovery.statuses[0];
await collect(async send => ({succeeded: send() === 200, reported_attempts: 1}));
// @ts-expect-error The operation has to check the result, not return a status code.
await collect(send => send());
// @ts-expect-error Callers must explicitly pick the total send budget.
await assertBudget(() => false);
await assertBudget(send => send() === 200, {maxAttempts: 1, stopOnExcess: true});
