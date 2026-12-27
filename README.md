# RetryProbe

[![CI](https://github.com/CVamsi27/retryprobe/actions/workflows/ci.yml/badge.svg)](https://github.com/CVamsi27/retryprobe/actions/workflows/ci.yml) · [MIT](LICENSE) · [Public alpha](https://github.com/CVamsi27/retryprobe/releases)

**How many HTTP requests does one call actually send?** An SDK that retries twice can turn a three-attempt wrapper into nine requests. RetryProbe runs six deterministic failure and recovery cases against your operation. It counts sends at the mock transport so hidden SDK retries show up in a failing test.

```text
rate_limit made 9 sends with a limit of 3. Check for retries in both SDK and wrapper.
```

Use it when upgrading an SDK, adding a fallback or investigating rate limits. Each implementation runs independently with zero runtime dependencies. You supply a repeat-safe operation and an in-memory transport. No API key or model is needed.

## Install the alpha

Install the versioned GitHub release asset for your runtime. [Release checksums](https://github.com/CVamsi27/retryprobe/releases/tag/v0.1.0-alpha.1) cover both files. Alternatively copy [retryprobe.py](https://github.com/CVamsi27/retryprobe/blob/main/retryprobe.py) or [retryprobe.mjs](https://github.com/CVamsi27/retryprobe/blob/main/retryprobe.mjs) and keep the MIT license.

### Python 3.10+

```sh
python -m pip install https://github.com/CVamsi27/retryprobe/releases/download/v0.1.0-alpha.1/retryprobe-0.1.0a1-py3-none-any.whl
```

```python
import asyncio
from retryprobe import assert_budget

def request(send):
    status = send()
    if status in (429, 503):
        status = send()
    return status == 200

trace = asyncio.run(assert_budget(request, max_attempts=2))
print(trace["recovery"])  # {'statuses': [503, 200], 'succeeded': True}
```

### Node.js 22+ · ESM and TypeScript

```sh
npm install -D --ignore-scripts https://github.com/CVamsi27/retryprobe/releases/download/v0.1.0-alpha.1/veillelabs-retryprobe-0.1.0-alpha.1.tgz
```

```js
import {assertBudget} from '@veillelabs/retryprobe';

function request(send) {
  let status = send();
  if (status === 429 || status === 503) status = send();
  return status === 200;
}

const trace = await assertBudget(request, {maxAttempts: 2});
console.log(trace.recovery); // { statuses: [503, 200], succeeded: true }
```

## Connect a real client

1. Create a fresh client inside the callback. Have its mock HTTP transport call `send()` exactly once per HTTP request. The function supplies the next status code. Build a valid synthetic response for your client.
2. Invoke your application wrapper once. Return `true` for a verified result and `false` for an expected provider failure. Propagate unexpected exceptions. Sync and async callbacks work in both runtimes.
3. Set the maximum number of sends **including the initial request**. Start with a test in your normal suite. Keep credentials out of the runner, disable external networking and set a timeout. RetryProbe does not intercept traffic or sandbox your code.

See the runnable [Python](examples/probe.py) and [Node](examples/demo-openai.mjs) OpenAI transports. Each has a control with one retry owner and another with stacked retries. [Run both integrations](CONTRIBUTING.md).

| Scenario | Mock response | Required result |
| --- | --- | --- |
| `ok` | 200 | Succeed immediately |
| `auth` | 401 | Stop after one send with fixed credentials |
| `bad_request` | 400 | Stop after one unchanged invalid request |
| `rate_limit` | 429 | Fail within the limit |
| `outage` | 503 | Fail within the limit |
| `recovery` | 503 then 200 | Succeed on the second send if allowed, otherwise stop at one |

The last response repeats. A limit of one disables retries in the **test expectation**. Configure the client separately. The collector rejects missing sends, incomplete results and more than 100 sends per scenario. Await all work before returning. Keep refresh flows, streams, deliberate tool rounds and independent requests in separate tests.

**Checking a counter.** If your API promises a total request count, return `{"succeeded": false, "reported_attempts": 1}` with the actual values for every case. Omit this check when your counter tracks wrapper iterations only.

**Replaying evidence.** Both modules export async `collect(operation)` to capture results without enforcing the budget. The Python CLI accepts six cases of UTF-8 JSON on stdin, up to 64 KiB. Send only status codes, boolean outcomes and optional reported totals. Exit codes are 0 for pass, 1 for policy failure and 2 for invalid input. Try the [sample traces](tests/traces) from the repository root.

```sh
python3 -m retryprobe --max-attempts 3 < tests/traces/sdk-only.json
# The next example intentionally exits 1.
python3 -m retryprobe --max-attempts 3 < tests/traces/cl-bench.json
```

The traces record synthetic responses. Attempt counts alone cannot establish production cost, latency, idempotency or output quality.

## When a job is retried too

For BullMQ workers, use the [two-layer testing guide](examples/worker.md) with [Retryglass](https://github.com/CVamsi27/retryglass). RetryProbe measures a single call. Retryglass checks business effects when the worker crashes and the job runs again.
