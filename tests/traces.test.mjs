// Cross-language replay only. Each standalone checker works without the other runtime.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {assertBudget} from '@veillelabs/retryprobe';

const cases = ['ok', 'bad_request', 'auth', 'rate_limit', 'outage', 'recovery'];
const cli = fileURLToPath(new URL('../retryprobe.py', import.meta.url));

// Expected numbers of diagnostics, including the opt-in check for a reported total.
for (const [file, maxAttempts, expected] of [
  ['control', 4, 0], ['agnostiq', 3, 0], ['sdk-only', 3, 0],
  ['reveal', 8, 4], ['eyevinn', 4, 2], ['multimind', 1, 5], ['embeddings', 1, 5],
  ['cl-bench', 3, 4], ['cl-bench-without-sdk-retries', 3, 4],
  ['vectara', 3, 4], ['vectara-without-sdk-retries', 3, 2],
  ['packmind', 5, 7], ['packmind-history', 5, 7], ['packmind-one-attempt', 1, 6],
]) {
  test(file + ' agrees across Node and Python', async () => {
    const input = readFileSync(new URL('./traces/' + file + '.json', import.meta.url), 'utf8');
    const trace = JSON.parse(input);
    let index = 0;
    function replay(send) {
      const {statuses, succeeded, reported_attempts} = trace[cases[index++]];
      for (const status of statuses) assert.equal(send(), status);
      return reported_attempts === undefined ? succeeded : {succeeded, reported_attempts};
    }
    const python = spawnSync('python3', ['-B', cli, '--max-attempts', String(maxAttempts)],
                             {input, encoding: 'utf8', timeout: 5000});
    assert.equal(python.status, expected ? 1 : 0, python.stderr || python.error?.message);
    const lines = python.stdout.trim().split('\n');
    assert.equal(lines.pop(), '6 cases checked, ' + expected + ' findings');
    assert.equal(lines.length, expected);
    const attempt = assertBudget(replay, {maxAttempts});
    if (expected) {
      await assert.rejects(attempt, error => {
        // The first two words identify the scenario and the kind of failure.
        const keys = messages => messages.map(line => line.split(' ').slice(0, 2).join(' '));
        assert.deepEqual(keys(error.message.split('\n')), keys(lines));
        return true;
      });
    } else {
      assert.deepEqual(await attempt, trace);
    }
    assert.equal(index, 6);
  });
}
