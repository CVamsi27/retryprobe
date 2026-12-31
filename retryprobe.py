"""Check one operation's mock transport traces. Python 3.10+, no dependencies."""

import argparse
import inspect
import json
import sys

# A scenario's last response repeats if the client keeps asking.
PLANS = {
    "ok": [200],
    "bad_request": [400],
    "auth": [401],
    "rate_limit": [429],
    "outage": [503],
    "recovery": [503, 200],
}
MAX_BYTES = 65536
MAX_SENDS = 100
MAX_SAFE_INT = 2**53 - 1  # Interoperable JSON integers.


def unique_keys(pairs):
    data = dict(pairs)
    if len(pairs) != len(data):
        raise ValueError
    return data


def parse(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError
    data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_keys)
    return _validate(data)


def _validate(data):
    if not isinstance(data, dict) or data.keys() != PLANS.keys():
        raise ValueError
    fields = {"statuses", "succeeded"}
    if isinstance(data["ok"], dict) and "reported_attempts" in data["ok"]:
        fields.add("reported_attempts")
    for name, plan in PLANS.items():
        row = data[name]
        if not isinstance(row, dict) or row.keys() != fields:
            raise ValueError
        if "reported_attempts" in row:
            total = row["reported_attempts"]
            if type(total) is not int or not 0 <= total <= MAX_SAFE_INT:
                raise ValueError("expected a nonnegative integer attempt count")
        statuses = row["statuses"]
        if not isinstance(statuses, list) or not statuses or type(row["succeeded"]) is not bool:
            raise ValueError
        for i, status in enumerate(statuses):
            if type(status) is not int or status != plan[min(i, len(plan) - 1)]:
                raise ValueError
    return data


def findings(data, budget):
    for name in PLANS:
        row = data[name]
        statuses = row["statuses"]
        n = len(statuses)
        reported = row.get("reported_attempts")
        if reported is not None and reported != n:
            unit = "attempt" if reported == 1 else "attempts"
            yield f"{name} reported {reported} {unit} but sent {n}. Check the counter and its scope."
        if 200 in statuses[:-1]:
            yield f"{name} continued after success. Stop the retry loop once a result is accepted."
        if name in ("bad_request", "auth") and n > 1:
            yield f"{name} made {n} sends. Exclude this permanent error from the retry predicate."
        elif n > budget:
            yield f"{name} made {n} sends with a limit of {budget}. Check for retries in both SDK and wrapper."
        should_succeed = name == "ok" or (name == "recovery" and budget >= 2)
        if row["succeeded"] and statuses[-1] != 200:
            yield f"{name} reported success without a successful response. Check error handling."
        elif should_succeed and not row["succeeded"]:
            yield f"{name} failed. Check transient retry handling and response parsing."


async def _run_case(operation, name, plan, limit):
    statuses = []
    closed = False
    overflow = False

    def next_status():
        nonlocal overflow
        if closed:
            raise RuntimeError(f"{name}: send after operation finished")
        if len(statuses) >= limit:
            overflow = True
            raise ValueError(f"{name}: more than {limit} sends")
        status = plan[min(len(statuses), len(plan) - 1)]
        statuses.append(status)
        return status

    try:
        result = operation(next_status)
        if inspect.isawaitable(result):
            result = await result
    finally:
        closed = True
    if overflow:
        raise ValueError(f"{name}: more than {limit} sends")
    if isinstance(result, dict) and result.keys() == {"succeeded", "reported_attempts"}:
        return {"statuses": statuses, **result}
    if not statuses or type(result) is not bool:
        raise ValueError(f"{name}: expected at least one send and a boolean outcome")
    return {"statuses": statuses, "succeeded": result}


async def collect(operation):
    """Call a sync or async operation(next_status) once per mock scenario.

    Call next_status() only from the transport, once per send. Return True for
    a valid application result and False for an expected provider error.
    To check a total, return a dict with succeeded and reported_attempts.
    """
    return await _run_cases(operation, MAX_SENDS)


async def _run_cases(operation, limit):
    cases = {key: await _run_case(operation, key, plan, limit) for key, plan in PLANS.items()}
    return _validate(cases)


async def assert_budget(operation, *, max_attempts, stop_on_excess=False):
    """Run directly inside an async test or via asyncio.run()."""
    if type(max_attempts) is not int or not 1 <= max_attempts <= MAX_SAFE_INT:
        raise ValueError("max_attempts must be a positive integer")
    if type(stop_on_excess) is not bool:
        raise ValueError("stop_on_excess must be a boolean")
    limit = min(max_attempts, MAX_SENDS) if stop_on_excess else MAX_SENDS
    cases = await _run_cases(operation, limit)
    problems = list(findings(cases, max_attempts))
    if problems:
        raise AssertionError("\n".join(problems))
    return cases


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--max-attempts", type=int, required=True, help="Includes the first send.")
    limit = parser.parse_args().max_attempts
    try:
        if not 1 <= limit <= MAX_SAFE_INT:
            raise ValueError
        data = parse(sys.stdin.buffer.read(MAX_BYTES + 1))
    except (ValueError, RecursionError):
        print(
            "incomplete evidence: provide six mock cases, valid statuses and a positive limit",
            file=sys.stderr,
        )
        return 2
    issues = list(findings(data, limit))
    for issue in issues:
        print(issue)
    print(f"{len(data)} cases checked, {len(issues)} findings")
    return int(bool(issues))


if __name__ == "__main__":
    sys.exit(main())
