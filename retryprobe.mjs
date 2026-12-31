// Node.js 22+. Supply one repeat-safe operation with a mock transport.
const plans = {
  ok: [200], bad_request: [400], auth: [401],
  rate_limit: [429], outage: [503], recovery: [503, 200],
};
const hardLimit = 100;

/** Call nextStatus() once per transport send. Return a boolean application outcome. */
export async function collect(operation) {
  return runCases(operation, hardLimit);
}

async function runCases(operation, maxSends) {
  const cases = {};
  for (const [name, plan] of Object.entries(plans)) {
    const statuses = [];
    let closed = false;
    let overflow = false;
    function nextStatus() {
      if (closed) throw Error(name + ': send after operation finished');
      if (statuses.length >= maxSends) {
        overflow = true;
        throw RangeError(name + ': more than ' + maxSends + ' sends');
      }
      const status = plan[Math.min(statuses.length, plan.length - 1)];
      statuses.push(status);
      return status;
    }
    let result;
    try {
      result = await operation(nextStatus);
    } finally {
      closed = true;
    }
    if (overflow) throw RangeError(name + ': more than ' + maxSends + ' sends');
    const measured = result !== null && typeof result === 'object';
    if (name !== 'ok' && measured !== Object.hasOwn(cases.ok, 'reported_attempts')) {
      throw TypeError('Report total attempts on all cases or none');
    }
    const succeeded = measured ? result.succeeded : result;
    if (!statuses.length || typeof succeeded !== 'boolean') {
      throw TypeError(name + ': expected at least one send and a boolean outcome');
    }
    cases[name] = {statuses, succeeded};
    if (measured) {
      const total = result.reported_attempts;
      if (Object.keys(result).length !== 2 || !Object.hasOwn(result, 'succeeded') ||
          !Object.hasOwn(result, 'reported_attempts') || !Number.isSafeInteger(total) || total < 0) {
        throw TypeError(name + ': expected only succeeded and an integer reported_attempts');
      }
      cases[name].reported_attempts = total;
    }
  }
  return cases;
}

/** Throw with every policy failure so node:test and CI fail on a regression. */
export async function assertBudget(operation, {maxAttempts, stopOnExcess = false} = {}) {
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
    throw RangeError('maxAttempts must be a positive integer');
  }
  if (typeof stopOnExcess !== 'boolean') throw TypeError('stopOnExcess must be a boolean');
  const cases = await runCases(operation, stopOnExcess ? Math.min(maxAttempts, hardLimit) : hardLimit);
  const problems = [];
  for (const [name, {statuses, succeeded, reported_attempts: reported}] of Object.entries(cases)) {
    const count = statuses.length;
    if (reported !== undefined && reported !== count) {
      const unit = reported === 1 ? ' attempt' : ' attempts';
      problems.push(name + ' reported ' + reported + unit + ' but sent ' + count +
                    '. Check the counter and its scope.');
    }
    if (statuses.slice(0, -1).includes(200)) {
      problems.push(name + ' continued after success. Stop once a result is accepted.');
    }
    if (['auth', 'bad_request'].includes(name) && count > 1) {
      problems.push(name + ' made ' + count + ' sends. Exclude this permanent error from retries.');
    } else if (count > maxAttempts) {
      problems.push(name + ' made ' + count + ' sends with a limit of ' + maxAttempts +
                    '. Check for retries in both SDK and wrapper.');
    }
    if (succeeded && statuses.at(-1) !== 200) {
      problems.push(name + ' reported success without a successful response. Check error handling.');
    } else if (!succeeded && (name === 'ok' || (name === 'recovery' && maxAttempts >= 2))) {
      problems.push(name + ' failed. Check transient retry handling and response parsing.');
    }
  }
  if (problems.length) throw Error(problems.join('\n'));
  return cases;
}
