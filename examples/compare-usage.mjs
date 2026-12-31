// Offline, matched evaluations only. Token volume is not a billing estimate.
import {readFileSync} from 'node:fs';

function requireValid(condition) {
  if (!condition) throw Error('Invalid evidence');
}

function summarize(rows) {
  requireValid(Array.isArray(rows) && rows.length > 0);
  const outcomes = new Map();
  let attempts = 0, unknownAttempts = 0, passed = 0, total = 0;
  for (const row of rows) {
    const {id, passed: success, tokens} = row;
    requireValid(Object.keys(row).length === 3 && typeof id === 'string' && id.trim() &&
      !outcomes.has(id) && typeof success === 'boolean' && Array.isArray(tokens) && tokens.length);
    outcomes.set(id, {passed: success, attempts: tokens.length});
    if (success) passed++;
    for (const count of tokens) {
      attempts++;
      if (count === null || count === 0) {
        unknownAttempts++;
        continue;
      }
      requireValid(Number.isSafeInteger(count) && count > 0);
      total += count;
      requireValid(Number.isSafeInteger(total));
    }
  }
  return {
    outcomes,
    metrics: {
      passed, attempts, unknownAttempts,
      tokens: unknownAttempts ? null : total,
      tokensPerPass: unknownAttempts || !passed ? null : total / passed,
    },
  };
}

function manifestError(manifest, before, after) {
  requireValid(Array.isArray(manifest) && manifest.length > 0);
  const expected = new Set();
  for (const entry of manifest) {
    const {id, baselineAttempts, candidateAttempts} = entry;
    requireValid(Object.keys(entry).length === 3 && typeof id === 'string' && id.trim() &&
      !expected.has(id) && Number.isSafeInteger(baselineAttempts) && baselineAttempts > 0 &&
      Number.isSafeInteger(candidateAttempts) && candidateAttempts > 0);
    expected.add(id);
  }
  if (expected.size !== before.size || expected.size !== after.size ||
      manifest.some(({id}) => !before.has(id) || !after.has(id))) {
    return 'Task coverage differs from the manifest.';
  }
  for (const [index, {id, baselineAttempts, candidateAttempts}] of manifest.entries()) {
    if (before.get(id).attempts !== baselineAttempts) {
      return 'Baseline attempt count mismatch at manifest row ' + (index + 1) + '.';
    }
    if (after.get(id).attempts !== candidateAttempts) {
      return 'Candidate attempt count mismatch at manifest row ' + (index + 1) + '.';
    }
  }
}

function compare(input) {
  const hasFloor = Object.hasOwn(input, 'minPassRate');
  requireValid(Object.keys(input).every(key =>
    ['baseline', 'candidate', 'minPassRate', 'manifest'].includes(key)));
  if (hasFloor) {
    requireValid(Number.isFinite(input.minPassRate) && input.minPassRate >= 0 && input.minPassRate <= 1);
  }
  const before = summarize(input.baseline);
  const after = summarize(input.candidate);
  if (Object.hasOwn(input, 'manifest')) {
    const error = manifestError(input.manifest, before.outcomes, after.outcomes);
    if (error) return {report: {error}, status: 2};
  }
  requireValid(before.outcomes.size === after.outcomes.size);
  const lostPassRows = [];
  let row = 0;
  for (const [id, {passed}] of before.outcomes) {
    row++;
    requireValid(after.outcomes.has(id));
    if (passed && !after.outcomes.get(id).passed) lostPassRows.push(row);
  }
  const baseline = before.metrics, candidate = after.metrics;
  const incomplete = !baseline.passed || baseline.unknownAttempts > 0 || candidate.unknownAttempts > 0;
  const belowMinPassRate = hasFloor && candidate.passed / row < input.minPassRate;
  const tokenDelta = incomplete || belowMinPassRate || lostPassRows.length
    ? null : candidate.tokens - baseline.tokens;
  const report = {tasks: row, baseline, candidate, lostPassRows, tokenDelta};
  if (hasFloor) {
    report.minPassRate = input.minPassRate;
    report.belowMinPassRate = belowMinPassRate;
  }
  const regression = belowMinPassRate || lostPassRows.length > 0 || tokenDelta > 0;
  return {report, status: incomplete ? 2 : regression ? 1 : 0};
}

try {
  const {report, status} = compare(JSON.parse(readFileSync(0, 'utf8')));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = status;
} catch {
  console.log(JSON.stringify({error: 'Expected matching task IDs, boolean results and one token count or null per attempt. Optional minPassRate must be a number from 0 to 1. Each manifest entry needs a unique id and positive integer baselineAttempts and candidateAttempts.'}));
  process.exitCode = 2;
}
