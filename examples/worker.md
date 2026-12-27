# Test a worker that sends a provider request

Suppose a BullMQ worker calls a model to classify an invoice, stores the classification and enqueues a notification. There are two separate failure modes.

1. **One execution sends too many requests.** Import the classification function into a normal test. Pass the mock client from the [Node example](demo-openai.mjs) and use `assertBudget` with a limit of three. A fixed 401 should stop after one request. A single 503 followed by 200 should recover in two. A persistent 429 should fail within three.
2. **A restarted job repeats a business effect.** Use a separate [Retryglass rehearsal](https://github.com/CVamsi27/retryglass#readme) with synthetic data. Declare the intended database and notification effects. Replay the same job after a crash between the write and the queue acknowledgement. Inspect the effect ledger for missing or duplicate effects.

Keep both tests in CI if both failures matter. An application can pass the request budget and still notify twice. A single notification can also hide excessive provider traffic. Never infer the count of committed effects from HTTP attempts.

The tools run independently. RetryProbe has no BullMQ, container or Retryglass dependency. The worker rehearsal needs its own disposable services and fixtures.
