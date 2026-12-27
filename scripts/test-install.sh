#!/usr/bin/env bash
# Run from the checkout root. The consuming project is outside the source tree.
set -euo pipefail
root="$PWD"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
npm pack --ignore-scripts --pack-destination "$scratch" --silent
python3 -m pip wheel --disable-pip-version-check --no-deps --wheel-dir "$scratch" .
cd "$scratch"
npm install --offline --ignore-scripts --no-fund --no-audit ./*.tgz
node --input-type=module <<'JS'
import {assertBudget} from '@veillelabs/retryprobe';
import assert from 'node:assert/strict';
const trace = await assertBudget(send => send() === 200, {maxAttempts: 1});
assert.deepEqual(trace.auth.statuses, [401]);
JS
python3 -m venv env
env/bin/python -m pip install --no-index ./*.whl
env/bin/python - <<'PY'
import asyncio
from retryprobe import assert_budget
trace = asyncio.run(assert_budget(lambda send: send() == 200, max_attempts=1))
assert trace["auth"]["statuses"] == [401]
PY
env/bin/retryprobe --max-attempts 3 < "$root/tests/traces/sdk-only.json"
code=0
env/bin/python -m retryprobe --max-attempts 3 < "$root/tests/traces/cl-bench.json" || code=$?
test "$code" = 1
