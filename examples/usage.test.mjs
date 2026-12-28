import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const cli = fileURLToPath(new URL('./compare-usage.mjs', import.meta.url));
const a = {id: 'privateTaskA', passed: true, tokens: [80, 20]};
const b = {id: 'privateTaskB', passed: true, tokens: [100]};

function compare(candidate, status, baseline = [a, b], options = {}) {
  const result = spawnSync(process.execPath, [cli], {
    encoding: 'utf8', input: JSON.stringify({baseline, candidate, ...options}), timeout: 5000,
  });
  assert.equal(result.status, status, result.stderr || result.stdout);
  assert.doesNotMatch(result.stdout + result.stderr, /privateTask|privateBody/);
  return JSON.parse(result.stdout);
}

test('counts every attempt and matches tasks by ID even after reordering', () => {
  const report = compare([b, {...a, tokens: [30]}], 0);
  assert.equal(report.baseline.attempts, 3);
  assert.equal(report.baseline.tokensPerPass, 100);
  assert.equal(report.candidate.tokensPerPass, 65);
  assert.equal(report.tokenDelta, -70);
  assert.equal(compare([a, b], 0).tokenDelta, 0);
  assert.equal(compare([{...a, tokens: [80, 40]}, b], 1).tokenDelta, 20);
});

test('an apparent saving cannot conceal a lost pass, even with the same pass rate', () => {
  const failed = {...a, passed: false, tokens: [1]};
  const report = compare([b, failed], 1, [a, {...b, passed: false}]);
  assert.deepEqual(report.lostPassRows, [1]);
  assert.equal(report.tokenDelta, null);
});

test('missing or zero usage cannot make a cancelled stream look free', () => {
  for (const value of [null, 0]) {
    const result = compare([{...a, tokens: [20, value]}, b], 2);
    assert.equal(result.candidate.unknownAttempts, 1);
    assert.equal(result.candidate.tokensPerPass, null);
    assert.equal(result.tokenDelta, null);
    assert.equal(compare([a, b], 2, [{...a, tokens: [value]}, b]).tokenDelta, null);
  }
});

test('refuses incomplete, duplicate, malformed or overflowing records', () => {
  for (const rows of [[], [a], [a, a], [a, {...b, id: 'c'}], [a, {...b, passed: 1}],
    [a, {...b, text: 'privateBody'}], ...[[], [-1], [1.5], ['1'], [Number.MAX_SAFE_INTEGER]]
      .map(tokens => [a, {...b, tokens}])]) {
    assert.ok(compare(rows, 2).error);
  }
});

test('zero passes and malformed input never produce a savings claim', () => {
  const none = [a, b].map(row => ({...row, passed: false}));
  assert.equal(compare([a, b], 2, none).tokenDelta, null);
  assert.equal(compare(none, 1).candidate.tokensPerPass, null);
  const result = spawnSync(process.execPath, [cli], {input: '{"privateBody":', encoding: 'utf8'});
  assert.equal(result.status, 2);
  assert.doesNotMatch(result.stdout + result.stderr, /privateBody/);
});

test('an optional quality floor catches a cheaper but equally inaccurate candidate', () => {
  const failed = {...b, passed: false};
  const base = [a, failed];
  const cheaper = [{...a, tokens: [10]}, failed];
  assert.equal(compare(cheaper, 0, base).tokenDelta, -90);
  const rejected = compare(cheaper, 1, base, {minPassRate: 0.9});
  assert.deepEqual(rejected.lostPassRows, []);
  assert.equal(rejected.belowMinPassRate, true);
  assert.equal(rejected.tokenDelta, null);
  assert.equal(compare(cheaper, 0, base, {minPassRate: 0.5}).belowMinPassRate, false);
  assert.equal(compare([a, b], 0, base, {minPassRate: 1}).belowMinPassRate, false);
});

test('quality thresholds reject invalid input and cannot override missing usage', () => {
  for (const minPassRate of [-0.1, 1.01, null, '0.9', true]) {
    assert.ok(compare([a, b], 2, [a, b], {minPassRate}).error);
  }
  assert.ok(compare([a, b], 2, [a, b], {minPassRtae: 1}).error);
  const incomplete = {...b, passed: false, tokens: [null]};
  assert.equal(compare([a, incomplete], 2, [a, b], {minPassRate: 1}).tokenDelta, null);
});

const manifest = [
  {id: b.id, baselineAttempts: 1, candidateAttempts: 1},
  {id: a.id, baselineAttempts: 2, candidateAttempts: 1},
];
const shorter = {...a, tokens: [30]};

test('an independent manifest accepts reordered tasks and different retry counts', () => {
  const report = compare([b, shorter], 0, [a, b], {manifest, minPassRate: 1});
  assert.equal(report.tokenDelta, -70);
  assert.equal(report.candidate.attempts, 2);
});

test('a manifest catches the same task dropped or replaced on both sides', () => {
  const other = {...b, id: 'privateTaskC'};
  for (const rows of [[b], [b, other], [a, b, other]]) {
    const report = compare(rows, 2, rows, {manifest});
    assert.match(report.error, /task coverage/i);
    assert.equal(report.tokenDelta, undefined);
  }
});

test('a missing or reassigned attempt is caught even when aggregate counts agree', () => {
  const missing = compare([shorter, b], 2, [shorter, b], {manifest});
  assert.match(missing.error, /baseline.*attempt.*row 2/i);
  const moved = compare([shorter, b], 2, [shorter, {...b, tokens: [20, 80]}], {manifest});
  assert.match(moved.error, /baseline.*attempt/i);
  const extra = compare([a, b], 2, [a, b], {manifest});
  assert.match(extra.error, /candidate.*attempt.*row 2/i);
});

test('malformed manifests and unknown options fail closed without echoing IDs', () => {
  const [first, second] = manifest;
  for (const invalid of [null, [], {}, [first, first], [first, null],
    [first, {...second, text: 'privateBody'}], [first, {id: a.id, baselineAttempts: 2}],
    ...[0, -1, 1.5, '1', null].map(candidateAttempts => [first, {...second, candidateAttempts}])]) {
    assert.ok(compare([shorter, b], 2, [a, b], {manifest: invalid}).error);
  }
  assert.ok(compare([shorter, b], 2, [a, b], {manifest, extra: 'privateBody'}).error);
});
